package repository

import (
	"context"
	"errors"
	"time"

	"tomo-backend/internal/modules/docs/domain"

	"gorm.io/gorm"
)

type NodeListFilter struct {
	Kind           string
	ParentID       *string
	HasParent      bool
	IncludeDeleted bool
	IncludeContent bool
	Since          *time.Time
}

type NodeRepository interface {
	Create(ctx context.Context, node *domain.Node) error
	FindByID(ctx context.Context, ownerID, id string) (*domain.Node, error)
	FindBySlug(ctx context.Context, ownerID, slug string) (*domain.Node, error)
	List(ctx context.Context, ownerID string, filter NodeListFilter) ([]domain.Node, error)
	UpdateFields(ctx context.Context, ownerID, id string, fields map[string]interface{}) error
	UpsertBatchLWW(ctx context.Context, ownerID string, nodes []domain.Node) error
	BatchMove(ctx context.Context, ownerID string, ids []string, parentID *string, updatedAt time.Time) (int64, error)
	BatchSoftDelete(ctx context.Context, ownerID string, ids []string, deletedAt time.Time) (int64, error)
	BatchDeleteForever(ctx context.Context, ownerID string, ids []string) (int64, error)
}

type nodeRepositoryImpl struct {
	db *gorm.DB
}

func NewNodeRepository(db *gorm.DB) NodeRepository {
	return &nodeRepositoryImpl{db: db}
}

func (r *nodeRepositoryImpl) Create(ctx context.Context, node *domain.Node) error {
	return r.db.WithContext(ctx).Create(node).Error
}

func (r *nodeRepositoryImpl) FindByID(ctx context.Context, ownerID, id string) (*domain.Node, error) {
	var node domain.Node
	err := r.db.WithContext(ctx).Where("id = ? AND owner_id = ?", id, ownerID).First(&node).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &node, nil
}

func (r *nodeRepositoryImpl) FindBySlug(ctx context.Context, ownerID, slug string) (*domain.Node, error) {
	var node domain.Node
	err := r.db.WithContext(ctx).Where("slug = ? AND owner_id = ?", slug, ownerID).First(&node).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &node, nil
}

func (r *nodeRepositoryImpl) List(ctx context.Context, ownerID string, filter NodeListFilter) ([]domain.Node, error) {
	q := r.db.WithContext(ctx).Model(&domain.Node{}).Where("owner_id = ?", ownerID)
	if !filter.IncludeContent {
		q = q.Select("id, owner_id, parent_id, kind, title, slug, status, sort_order, metadata, content_hash, version, deleted_at, created_at, updated_at")
	}
	if filter.Kind != "" {
		q = q.Where("kind = ?", filter.Kind)
	}
	if filter.HasParent {
		if filter.ParentID == nil || *filter.ParentID == "" {
			q = q.Where("parent_id IS NULL")
		} else {
			q = q.Where("parent_id = ?", *filter.ParentID)
		}
	}
	if !filter.IncludeDeleted {
		q = q.Where("deleted_at IS NULL")
	}
	if filter.Since != nil {
		q = q.Where("updated_at >= ?", *filter.Since)
	}
	var nodes []domain.Node
	err := q.Order("sort_order ASC, updated_at DESC").Find(&nodes).Error
	return nodes, err
}

func (r *nodeRepositoryImpl) UpdateFields(ctx context.Context, ownerID, id string, fields map[string]interface{}) error {
	return r.db.WithContext(ctx).Model(&domain.Node{}).
		Where("id = ? AND owner_id = ?", id, ownerID).
		Updates(fields).Error
}

func (r *nodeRepositoryImpl) UpsertBatchLWW(ctx context.Context, ownerID string, nodes []domain.Node) error {
	if len(nodes) == 0 {
		return nil
	}
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		for _, incoming := range nodes {
			incoming.OwnerID = ownerID
			var existing domain.Node
			err := tx.Where("id = ? AND owner_id = ?", incoming.ID, ownerID).First(&existing).Error
			if errors.Is(err, gorm.ErrRecordNotFound) {
				if incoming.Version <= 0 {
					incoming.Version = 1
				}
				if err := tx.Create(&incoming).Error; err != nil {
					return err
				}
				continue
			}
			if err != nil {
				return err
			}
			// Last-write-wins based on UpdatedAt
			if !incoming.UpdatedAt.Before(existing.UpdatedAt) {
				updates := map[string]interface{}{
					"parent_id":    incoming.ParentID,
					"kind":         incoming.Kind,
					"title":        incoming.Title,
					"slug":         incoming.Slug,
					"status":       incoming.Status,
					"sort_order":   incoming.SortOrder,
					"metadata":     incoming.Metadata,
					"content_hash": incoming.ContentHash,
					"version":      existing.Version + 1,
					"deleted_at":   incoming.DeletedAt,
					"updated_at":   incoming.UpdatedAt,
				}
				// Preserve existing content if incoming payload omitted content for non-folder nodes
				if incoming.Content != "" || incoming.Kind == "folder" || existing.Content == "" {
					updates["content"] = incoming.Content
				}
				if err := tx.Model(&domain.Node{}).
					Where("id = ? AND owner_id = ?", incoming.ID, ownerID).
					Updates(updates).Error; err != nil {
					return err
				}
			}
		}
		return nil
	})
}

func (r *nodeRepositoryImpl) BatchMove(ctx context.Context, ownerID string, ids []string, parentID *string, updatedAt time.Time) (int64, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	res := r.db.WithContext(ctx).Model(&domain.Node{}).
		Where("owner_id = ? AND id IN ?", ownerID, ids).
		Updates(map[string]interface{}{
			"parent_id":  parentID,
			"updated_at": updatedAt,
		})
	return res.RowsAffected, res.Error
}

func (r *nodeRepositoryImpl) BatchSoftDelete(ctx context.Context, ownerID string, ids []string, deletedAt time.Time) (int64, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	res := r.db.WithContext(ctx).Model(&domain.Node{}).
		Where("owner_id = ? AND id IN ?", ownerID, ids).
		Updates(map[string]interface{}{
			"deleted_at": deletedAt,
			"updated_at": deletedAt,
		})
	return res.RowsAffected, res.Error
}

func (r *nodeRepositoryImpl) BatchDeleteForever(ctx context.Context, ownerID string, ids []string) (int64, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	res := r.db.WithContext(ctx).
		Where("owner_id = ? AND id IN ?", ownerID, ids).
		Delete(&domain.Node{})
	return res.RowsAffected, res.Error
}
