package repository

import (
	"context"
	"errors"
	"strings"
	"time"

	"tomo-backend/internal/modules/docs/domain"

	"gorm.io/gorm"
)

type CanvasRepository interface {
	CreateCanvas(ctx context.Context, canvas *domain.Canvas) error
	FindByID(ctx context.Context, id string) (*domain.Canvas, error)
	UpdateCanvas(ctx context.Context, canvas *domain.Canvas) error
	UpdateCanvasFields(ctx context.Context, id string, fields map[string]interface{}) error
	DeleteCanvas(ctx context.Context, id string) error
	ListCanvases(ctx context.Context, ownerID string, page, pageSize int, search string) ([]domain.Canvas, int64, error)
	ListCanvasesWithOptions(ctx context.Context, ownerID string, page, pageSize int, search string, includeScene bool) ([]domain.Canvas, int64, error)
	BatchUpdateMetadata(ctx context.Context, ownerID string, metadataByID map[string]string) (int64, error)
	BatchDelete(ctx context.Context, ownerID string, ids []string) (int64, error)
}

type canvasRepositoryImpl struct {
	db *gorm.DB
}

func NewCanvasRepository(db *gorm.DB) CanvasRepository {
	return &canvasRepositoryImpl{db: db}
}

func (r *canvasRepositoryImpl) CreateCanvas(ctx context.Context, canvas *domain.Canvas) error {
	return r.db.WithContext(ctx).Create(canvas).Error
}

func (r *canvasRepositoryImpl) FindByID(ctx context.Context, id string) (*domain.Canvas, error) {
	var canvas domain.Canvas
	trimmed := strings.TrimPrefix(id, "canvas-")
	withPrefix := "canvas-" + trimmed
	candidates := []string{id, trimmed, withPrefix}

	err := r.db.WithContext(ctx).Where("id IN ?", candidates).First(&canvas).Error
	if err == nil {
		return &canvas, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}

	err = r.db.WithContext(ctx).Where("slug IN ?", candidates).First(&canvas).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	return &canvas, err
}

func (r *canvasRepositoryImpl) UpdateCanvas(ctx context.Context, canvas *domain.Canvas) error {
	return r.db.WithContext(ctx).Save(canvas).Error
}

func (r *canvasRepositoryImpl) UpdateCanvasFields(ctx context.Context, id string, fields map[string]interface{}) error {
	if len(fields) == 0 {
		return nil
	}
	return r.db.WithContext(ctx).Model(&domain.Canvas{}).Where("id = ?", id).Updates(fields).Error
}

func (r *canvasRepositoryImpl) DeleteCanvas(ctx context.Context, id string) error {
	return r.db.WithContext(ctx).Where("id = ?", id).Delete(&domain.Canvas{}).Error
}

func (r *canvasRepositoryImpl) ListCanvases(ctx context.Context, ownerID string, page, pageSize int, search string) ([]domain.Canvas, int64, error) {
	return r.ListCanvasesWithOptions(ctx, ownerID, page, pageSize, search, true)
}

func (r *canvasRepositoryImpl) ListCanvasesWithOptions(ctx context.Context, ownerID string, page, pageSize int, search string, includeScene bool) ([]domain.Canvas, int64, error) {
	var canvases []domain.Canvas
	var total int64

	if page <= 0 {
		page = 1
	}
	if pageSize <= 0 {
		pageSize = 20
	}
	offset := (page - 1) * pageSize

	query := r.db.WithContext(ctx).Model(&domain.Canvas{})
	if ownerID != "" {
		query = query.Where("owner_id = ?", ownerID)
	}
	if search != "" {
		like := "%" + search + "%"
		query = query.Where("title LIKE ? OR metadata LIKE ?", like, like)
	}

	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}

	selectQuery := query.Omit("yjs_state_vector")
	if !includeScene {
		selectQuery = selectQuery.Omit("scene")
	}

	err := selectQuery.Offset(offset).Limit(pageSize).Order("updated_at desc").Find(&canvases).Error
	return canvases, total, err
}

func (r *canvasRepositoryImpl) BatchUpdateMetadata(ctx context.Context, ownerID string, metadataByID map[string]string) (int64, error) {
	if len(metadataByID) == 0 {
		return 0, nil
	}
	var affected int64
	now := time.Now()
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		for id, meta := range metadataByID {
			q := tx.Model(&domain.Canvas{}).Where("id = ?", id)
			if ownerID != "" {
				q = q.Where("owner_id = ?", ownerID)
			}
			res := q.Updates(map[string]interface{}{
				"metadata":   meta,
				"updated_at": now,
			})
			if res.Error != nil {
				return res.Error
			}
			affected += res.RowsAffected
		}
		return nil
	})
	return affected, err
}

func (r *canvasRepositoryImpl) BatchDelete(ctx context.Context, ownerID string, ids []string) (int64, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	var affected int64
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		q := tx.Where("id IN ?", ids)
		if ownerID != "" {
			q = q.Where("owner_id = ?", ownerID)
		}
		res := q.Delete(&domain.Canvas{})
		affected = res.RowsAffected
		return res.Error
	})
	return affected, err
}
