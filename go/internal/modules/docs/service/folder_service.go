package service

import (
	"context"
	"strings"
	"time"

	"tomo-backend/internal/modules/docs/domain"
	"tomo-backend/internal/modules/docs/dto"
	"tomo-backend/internal/modules/docs/repository"
)

type FolderService interface {
	ListFolders(ctx context.Context, ownerID string) ([]dto.FolderDto, error)
	SyncFolders(ctx context.Context, ownerID string, req dto.SyncFoldersRequest) ([]dto.FolderDto, error)
	DeleteFolderForever(ctx context.Context, ownerID, id string) error
	SetNodeService(ns NodeService)
}

type folderServiceImpl struct {
	folderRepo  repository.FolderRepository
	nodeService NodeService
}

func NewFolderService(folderRepo repository.FolderRepository) FolderService {
	return &folderServiceImpl{folderRepo: folderRepo}
}

func (s *folderServiceImpl) SetNodeService(ns NodeService) {
	s.nodeService = ns
}

func parseTimeOrNow(raw string) time.Time {
	if raw == "" {
		return time.Now().UTC()
	}
	if t, err := time.Parse(time.RFC3339Nano, raw); err == nil {
		return t.UTC()
	}
	if t, err := time.Parse(time.RFC3339, raw); err == nil {
		return t.UTC()
	}
	return time.Now().UTC()
}

func parseNullableTime(raw *string) *time.Time {
	if raw == nil || strings.TrimSpace(*raw) == "" {
		return nil
	}
	if t, err := time.Parse(time.RFC3339Nano, *raw); err == nil {
		u := t.UTC()
		return &u
	}
	if t, err := time.Parse(time.RFC3339, *raw); err == nil {
		u := t.UTC()
		return &u
	}
	return nil
}

func (s *folderServiceImpl) ListFolders(ctx context.Context, ownerID string) ([]dto.FolderDto, error) {
	rows, err := s.folderRepo.ListByOwner(ctx, ownerID)
	if err != nil {
		return nil, err
	}
	out := make([]dto.FolderDto, 0, len(rows))
	for i := range rows {
		out = append(out, dto.ToFolderDto(&rows[i]))
	}
	return out, nil
}

func (s *folderServiceImpl) SyncFolders(ctx context.Context, ownerID string, req dto.SyncFoldersRequest) ([]dto.FolderDto, error) {
	if len(req.Folders) > 0 {
		entities := make([]domain.Folder, 0, len(req.Folders))
		for _, item := range req.Folders {
			id := strings.TrimSpace(item.ID)
			if id == "" {
				continue
			}
			name := strings.TrimSpace(item.Name)
			if name == "" {
				name = "Untitled Folder"
			}
			var parentID *string
			if item.ParentID != nil && strings.TrimSpace(*item.ParentID) != "" {
				p := strings.TrimSpace(*item.ParentID)
				if p != id {
					parentID = &p
				}
			}
			entities = append(entities, domain.Folder{
				ID:        id,
				OwnerID:   ownerID,
				Name:      name,
				ParentID:  parentID,
				DeletedAt: parseNullableTime(item.DeletedAt),
				CreatedAt: parseTimeOrNow(item.CreatedAt),
				UpdatedAt: parseTimeOrNow(item.UpdatedAt),
			})
		}
		if err := s.folderRepo.UpsertBatch(ctx, ownerID, entities); err != nil {
			return nil, err
		}
		if s.nodeService != nil {
			for _, f := range entities {
				_ = s.nodeService.UpsertFromLegacy(ctx, domain.Node{
					ID:        f.ID,
					OwnerID:   ownerID,
					ParentID:  f.ParentID,
					Kind:      "folder",
					Title:     f.Name,
					Status:    "PUBLISHED",
					DeletedAt: f.DeletedAt,
					CreatedAt: f.CreatedAt,
					UpdatedAt: f.UpdatedAt,
				})
			}
		}
	}
	return s.ListFolders(ctx, ownerID)
}

func (s *folderServiceImpl) DeleteFolderForever(ctx context.Context, ownerID, id string) error {
	if s.nodeService != nil {
		_ = s.nodeService.DeleteNode(ctx, ownerID, id, true)
	}
	return s.folderRepo.DeleteForever(ctx, ownerID, id)
}
