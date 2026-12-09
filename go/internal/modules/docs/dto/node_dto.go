package dto

import (
	"time"

	"tomo-backend/internal/modules/docs/domain"
)

type NodeDto struct {
	ID          string  `json:"id"`
	OwnerID     string  `json:"ownerId"`
	ParentID    *string `json:"parentId"`
	Kind        string  `json:"kind"`
	Title       string  `json:"title"`
	Slug        string  `json:"slug"`
	Status      string  `json:"status"`
	SortOrder   int     `json:"sortOrder"`
	Metadata    string  `json:"metadata"`
	Content     string  `json:"content,omitempty"`
	ContentHash string  `json:"contentHash"`
	Version     int64   `json:"version"`
	DeletedAt   *string `json:"deletedAt"`
	CreatedAt   string  `json:"createdAt"`
	UpdatedAt   string  `json:"updatedAt"`
}

type NodeTreeItem struct {
	NodeDto
	Children []NodeTreeItem `json:"children,omitempty"`
}

type CreateNodeRequest struct {
	ID        string  `json:"id"`
	ParentID  *string `json:"parent_id"`
	Kind      string  `json:"kind" binding:"required"`
	Title     string  `json:"title"`
	Slug      string  `json:"slug"`
	Status    string  `json:"status"`
	SortOrder int     `json:"sort_order"`
	Metadata  string  `json:"metadata"`
	Content   string  `json:"content"`
}

type UpdateNodeRequest struct {
	ParentID  **string `json:"parent_id"`
	Title     *string  `json:"title"`
	Slug      *string  `json:"slug"`
	Status    *string  `json:"status"`
	SortOrder *int     `json:"sort_order"`
	Metadata  *string  `json:"metadata"`
	Content   *string  `json:"content"`
	DeletedAt **string `json:"deleted_at"`
}

type NodeSyncItem struct {
	ID          string  `json:"id" binding:"required"`
	ParentID    *string `json:"parent_id"`
	Kind        string  `json:"kind" binding:"required"`
	Title       string  `json:"title"`
	Slug        string  `json:"slug"`
	Status      string  `json:"status"`
	SortOrder   int     `json:"sort_order"`
	Metadata    string  `json:"metadata"`
	Content     string  `json:"content"`
	ContentHash string  `json:"content_hash"`
	DeletedAt   *string `json:"deleted_at"`
	CreatedAt   string  `json:"created_at"`
	UpdatedAt   string  `json:"updated_at"`
}

type SyncNodesRequest struct {
	Since *string        `json:"since"`
	Nodes []NodeSyncItem `json:"nodes"`
}

type SyncNodesResponse struct {
	Items      []NodeDto `json:"items"`
	ServerTime string    `json:"server_time"`
}

type BatchMoveNodesRequest struct {
	IDs      []string `json:"ids" binding:"required,min=1"`
	ParentID *string  `json:"parent_id"`
}

type BatchDeleteNodesRequest struct {
	IDs     []string `json:"ids" binding:"required,min=1"`
	Forever bool     `json:"forever"`
}

type NodeListResponse struct {
	Items []NodeDto `json:"items"`
	Total int       `json:"total"`
}

func ToNodeDto(n *domain.Node, includeContent bool) NodeDto {
	var deletedAt *string
	if n.DeletedAt != nil {
		s := n.DeletedAt.UTC().Format(time.RFC3339Nano)
		deletedAt = &s
	}
	content := ""
	if includeContent {
		content = n.Content
	}
	return NodeDto{
		ID:          n.ID,
		OwnerID:     n.OwnerID,
		ParentID:    n.ParentID,
		Kind:        n.Kind,
		Title:       n.Title,
		Slug:        n.Slug,
		Status:      n.Status,
		SortOrder:   n.SortOrder,
		Metadata:    n.Metadata,
		Content:     content,
		ContentHash: n.ContentHash,
		Version:     n.Version,
		DeletedAt:   deletedAt,
		CreatedAt:   n.CreatedAt.UTC().Format(time.RFC3339Nano),
		UpdatedAt:   n.UpdatedAt.UTC().Format(time.RFC3339Nano),
	}
}
