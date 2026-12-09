package service

import (
	"encoding/json"
	"strings"

	"tomo-backend/internal/modules/docs/domain"

	"gorm.io/gorm"
)

func extractFolderIDFromMetadata(meta string) *string {
	if strings.TrimSpace(meta) == "" {
		return nil
	}
	var parsed struct {
		FolderID *string `json:"folderId"`
	}
	if err := json.Unmarshal([]byte(meta), &parsed); err != nil {
		return nil
	}
	if parsed.FolderID == nil || strings.TrimSpace(*parsed.FolderID) == "" {
		return nil
	}
	v := strings.TrimSpace(*parsed.FolderID)
	return &v
}

// MigrateLegacyToNodes idempotently copies existing folders, docs, and canvases into the unified nodes table.
func MigrateLegacyToNodes(db *gorm.DB) error {
	existingIDs := make(map[string]struct{})
	var ids []string
	if err := db.Model(&domain.Node{}).Pluck("id", &ids).Error; err == nil {
		for _, id := range ids {
			existingIDs[id] = struct{}{}
		}
	}

	// 1. Folders
	if db.Migrator().HasTable(&domain.Folder{}) {
		var folders []domain.Folder
		if err := db.Find(&folders).Error; err == nil {
			for _, f := range folders {
				if _, ok := existingIDs[f.ID]; ok {
					continue
				}
				n := domain.Node{
					ID:          f.ID,
					OwnerID:     f.OwnerID,
					ParentID:    f.ParentID,
					Kind:        "folder",
					Title:       f.Name,
					Status:      "PUBLISHED",
					ContentHash: ComputeNodeHash("folder", f.Name, "PUBLISHED", "", ""),
					Version:     1,
					DeletedAt:   f.DeletedAt,
					CreatedAt:   f.CreatedAt,
					UpdatedAt:   f.UpdatedAt,
				}
				if err := db.Create(&n).Error; err == nil {
					existingIDs[f.ID] = struct{}{}
				}
			}
		}
	}

	// 2. Docs
	if db.Migrator().HasTable(&domain.Doc{}) {
		var docs []domain.Doc
		if err := db.Find(&docs).Error; err == nil {
			for _, d := range docs {
				if _, ok := existingIDs[d.ID]; ok {
					continue
				}
				parentID := d.ParentID
				if parentID == nil {
					parentID = extractFolderIDFromMetadata(d.Metadata)
				}
				status := string(d.Status)
				if status == "" {
					status = "DRAFT"
				}
				n := domain.Node{
					ID:          d.ID,
					OwnerID:     d.OwnerID,
					ParentID:    parentID,
					Kind:        "doc",
					Title:       d.Title,
					Slug:        d.Slug,
					Status:      status,
					Metadata:    d.Metadata,
					Content:     d.Content,
					ContentHash: ComputeNodeHash("doc", d.Title, status, d.Metadata, d.Content),
					Version:     1,
					CreatedAt:   d.CreatedAt,
					UpdatedAt:   d.UpdatedAt,
				}
				if err := db.Create(&n).Error; err == nil {
					existingIDs[d.ID] = struct{}{}
				}
			}
		}
	}

	// 3. Canvases
	if db.Migrator().HasTable(&domain.Canvas{}) {
		var canvases []domain.Canvas
		if err := db.Find(&canvases).Error; err == nil {
			for _, c := range canvases {
				if _, ok := existingIDs[c.ID]; ok {
					continue
				}
				parentID := extractFolderIDFromMetadata(c.Metadata)
				n := domain.Node{
					ID:          c.ID,
					OwnerID:     c.OwnerID,
					ParentID:    parentID,
					Kind:        "canvas",
					Title:       c.Title,
					Slug:        c.Slug,
					Status:      "PUBLISHED",
					Metadata:    c.Metadata,
					Content:     c.Scene,
					ContentHash: ComputeNodeHash("canvas", c.Title, "PUBLISHED", c.Metadata, c.Scene),
					Version:     1,
					CreatedAt:   c.CreatedAt,
					UpdatedAt:   c.UpdatedAt,
				}
				if err := db.Create(&n).Error; err == nil {
					existingIDs[c.ID] = struct{}{}
				}
			}
		}
	}

	return nil
}
