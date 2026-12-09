package delivery

import (
	"tomo-backend/internal/infrastructure/response"
	"tomo-backend/internal/infrastructure/security"
	"tomo-backend/internal/modules/docs/dto"
	"tomo-backend/internal/modules/docs/service"

	"github.com/gin-gonic/gin"
)

type FolderHandler struct {
	folderService service.FolderService
}

func NewFolderHandler(folderService service.FolderService) *FolderHandler {
	return &FolderHandler{folderService: folderService}
}

func (h *FolderHandler) ListFolders(c *gin.Context) {
	userIDVal, _ := c.Get(security.CtxUserID)
	userID := userIDVal.(string)

	items, err := h.folderService.ListFolders(c.Request.Context(), userID)
	if err != nil {
		response.InternalServerError(c, "Failed to list folders", err)
		return
	}
	response.Success(c, "Folders fetched successfully", dto.FolderListResponse{Items: items})
}

func (h *FolderHandler) SyncFolders(c *gin.Context) {
	userIDVal, _ := c.Get(security.CtxUserID)
	userID := userIDVal.(string)

	var req dto.SyncFoldersRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "Invalid request body", err)
		return
	}

	items, err := h.folderService.SyncFolders(c.Request.Context(), userID, req)
	if err != nil {
		response.InternalServerError(c, "Failed to sync folders", err)
		return
	}
	response.Success(c, "Folders synced successfully", dto.FolderListResponse{Items: items})
}

func (h *FolderHandler) DeleteFolderForever(c *gin.Context) {
	userIDVal, _ := c.Get(security.CtxUserID)
	userID := userIDVal.(string)
	id := c.Param("id")

	if err := h.folderService.DeleteFolderForever(c.Request.Context(), userID, id); err != nil {
		response.InternalServerError(c, "Failed to delete folder", err)
		return
	}
	response.Success(c, "Folder deleted successfully", nil)
}
