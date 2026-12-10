package delivery

import (
	"errors"
	"strings"
	"time"

	"tomo-backend/internal/infrastructure/response"
	"tomo-backend/internal/infrastructure/security"
	"tomo-backend/internal/modules/docs/dto"
	"tomo-backend/internal/modules/docs/repository"
	"tomo-backend/internal/modules/docs/service"

	"github.com/gin-gonic/gin"
)

type NodeHandler struct {
	nodeService service.NodeService
}

func NewNodeHandler(nodeService service.NodeService) *NodeHandler {
	return &NodeHandler{nodeService: nodeService}
}

func (h *NodeHandler) ListNodes(c *gin.Context) {
	userIDVal, _ := c.Get(security.CtxUserID)
	userID := userIDVal.(string)

	filter := repository.NodeListFilter{
		Kind:           strings.TrimSpace(c.Query("kind")),
		IncludeDeleted: c.Query("include_deleted") == "true",
		IncludeContent: c.Query("include_content") != "false",
	}
	if p, ok := c.GetQuery("parent_id"); ok {
		filter.HasParent = true
		if strings.TrimSpace(p) != "" && p != "null" && p != "root" {
			val := strings.TrimSpace(p)
			filter.ParentID = &val
		}
	}
	if sinceStr := strings.TrimSpace(c.Query("since")); sinceStr != "" {
		if t, err := time.Parse(time.RFC3339Nano, sinceStr); err == nil {
			filter.Since = &t
		} else if t, err := time.Parse(time.RFC3339, sinceStr); err == nil {
			filter.Since = &t
		}
	}

	items, err := h.nodeService.ListNodes(c.Request.Context(), userID, filter)
	if err != nil {
		response.InternalServerError(c, "Failed to list nodes", err)
		return
	}
	response.Success(c, "Nodes fetched successfully", dto.NodeListResponse{
		Items: items,
		Total: len(items),
	})
}

func (h *NodeHandler) GetNodeTree(c *gin.Context) {
	userIDVal, _ := c.Get(security.CtxUserID)
	userID := userIDVal.(string)
	includeDeleted := c.Query("include_deleted") == "true"

	tree, err := h.nodeService.GetNodeTree(c.Request.Context(), userID, includeDeleted)
	if err != nil {
		response.InternalServerError(c, "Failed to get node tree", err)
		return
	}
	response.Success(c, "Node tree fetched successfully", tree)
}

func (h *NodeHandler) GetNodeByID(c *gin.Context) {
	userIDVal, _ := c.Get(security.CtxUserID)
	userID := userIDVal.(string)
	id := c.Param("id")

	node, err := h.nodeService.GetNodeByID(c.Request.Context(), userID, id)
	if err != nil {
		if errors.Is(err, service.ErrNodeNotFound) {
			response.NotFound(c, "Node not found")
			return
		}
		response.InternalServerError(c, "Failed to get node", err)
		return
	}
	response.Success(c, "Node fetched successfully", node)
}

func (h *NodeHandler) CreateNode(c *gin.Context) {
	userIDVal, _ := c.Get(security.CtxUserID)
	userID := userIDVal.(string)

	var req dto.CreateNodeRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "Invalid request body", err)
		return
	}

	node, err := h.nodeService.CreateNode(c.Request.Context(), userID, req)
	if err != nil {
		response.InternalServerError(c, "Failed to create node", err)
		return
	}
	response.Created(c, "Node created successfully", node)
}

func (h *NodeHandler) UpdateNode(c *gin.Context) {
	userIDVal, _ := c.Get(security.CtxUserID)
	userID := userIDVal.(string)
	id := c.Param("id")

	var req dto.UpdateNodeRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "Invalid request body", err)
		return
	}

	node, err := h.nodeService.UpdateNode(c.Request.Context(), userID, id, req)
	if err != nil {
		if errors.Is(err, service.ErrNodeNotFound) {
			response.NotFound(c, "Node not found")
			return
		}
		if errors.Is(err, service.ErrNodeCycle) {
			response.BadRequest(c, err.Error(), err)
			return
		}
		response.InternalServerError(c, "Failed to update node", err)
		return
	}
	response.Success(c, "Node updated successfully", node)
}

func (h *NodeHandler) DeleteNode(c *gin.Context) {
	userIDVal, _ := c.Get(security.CtxUserID)
	userID := userIDVal.(string)
	id := c.Param("id")
	forever := c.Query("forever") == "true"

	if err := h.nodeService.DeleteNode(c.Request.Context(), userID, id, forever); err != nil {
		response.InternalServerError(c, "Failed to delete node", err)
		return
	}
	response.Success(c, "Node deleted successfully", nil)
}

func (h *NodeHandler) BatchMoveNodes(c *gin.Context) {
	userIDVal, _ := c.Get(security.CtxUserID)
	userID := userIDVal.(string)

	var req dto.BatchMoveNodesRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "Invalid request body", err)
		return
	}

	affected, err := h.nodeService.BatchMoveNodes(c.Request.Context(), userID, req)
	if err != nil {
		if errors.Is(err, service.ErrNodeCycle) {
			response.BadRequest(c, err.Error(), err)
			return
		}
		response.InternalServerError(c, "Failed to move nodes", err)
		return
	}
	response.Success(c, "Nodes moved successfully", dto.BatchActionResponse{Affected: affected})
}

func (h *NodeHandler) BatchDeleteNodes(c *gin.Context) {
	userIDVal, _ := c.Get(security.CtxUserID)
	userID := userIDVal.(string)

	var req dto.BatchDeleteNodesRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "Invalid request body", err)
		return
	}

	affected, err := h.nodeService.BatchDeleteNodes(c.Request.Context(), userID, req)
	if err != nil {
		response.InternalServerError(c, "Failed to delete nodes", err)
		return
	}
	response.Success(c, "Nodes deleted successfully", dto.BatchActionResponse{Affected: affected})
}

func (h *NodeHandler) SyncNodes(c *gin.Context) {
	userIDVal, _ := c.Get(security.CtxUserID)
	userID := userIDVal.(string)

	var req dto.SyncNodesRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "Invalid request body", err)
		return
	}

	res, err := h.nodeService.SyncNodes(c.Request.Context(), userID, req)
	if err != nil {
		response.InternalServerError(c, "Failed to sync nodes", err)
		return
	}
	response.Success(c, "Nodes synced successfully", res)
}
