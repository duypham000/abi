package dto

import (
	"time"

	"tomo-backend/internal/modules/docs/domain"
)

type FolderSyncItem struct {
	ID        string  `json:"id" binding:"required"`
	Name      string  `json:"name"`
	ParentID  *string `json:"parent_id"`
	DeletedAt *string `json:"deleted_at"`
	CreatedAt string  `json:"created_at"`
	UpdatedAt string  `json:"updated_at"`
}

type SyncFoldersRequest struct {
	Folders []FolderSyncItem `json:"folders"`
}

type FolderDto struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	ParentID  *string `json:"parentId"`
	DeletedAt *string `json:"deletedAt"`
	CreatedAt string  `json:"createdAt"`
	UpdatedAt string  `json:"updatedAt"`
}

type FolderListResponse struct {
	Items []FolderDto `json:"items"`
}

func ToFolderDto(f *domain.Folder) FolderDto {
	var deletedAt *string
	if f.DeletedAt != nil {
		s := f.DeletedAt.UTC().Format(time.RFC3339Nano)
		deletedAt = &s
	}
	return FolderDto{
		ID:        f.ID,
		Name:      f.Name,
		ParentID:  f.ParentID,
		DeletedAt: deletedAt,
		CreatedAt: f.CreatedAt.UTC().Format(time.RFC3339Nano),
		UpdatedAt: f.UpdatedAt.UTC().Format(time.RFC3339Nano),
	}
}
