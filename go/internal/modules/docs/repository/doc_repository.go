package repository

import (
	"context"
	"errors"
	"strings"
	"time"

	"tomo-backend/internal/modules/docs/domain"

	"gorm.io/gorm"
)

type DocRepository interface {
	CreateDoc(ctx context.Context, doc *domain.Doc) error
	FindByID(ctx context.Context, id string) (*domain.Doc, error)
	FindBySlug(ctx context.Context, slug string) (*domain.Doc, error)
	// FindBySlugAndOwner looks up a doc by exact slug AND owner_id — used for idempotent git sync.
	FindBySlugAndOwner(ctx context.Context, slug, ownerID string) (*domain.Doc, error)
	UpdateDoc(ctx context.Context, doc *domain.Doc) error
	UpdateDocFields(ctx context.Context, id string, fields map[string]interface{}) error
	DeleteDoc(ctx context.Context, id string) error
	ListDocs(ctx context.Context, ownerID string, parentID *string, page, pageSize int, search string) ([]domain.Doc, int64, error)
	ListDocsWithOptions(ctx context.Context, ownerID string, parentID *string, page, pageSize int, search string, includeContent bool) ([]domain.Doc, int64, error)
	ListDocSummaries(ctx context.Context, ownerID string) ([]domain.Doc, error)
	ListAllDocs(ctx context.Context, ownerID string, since *time.Time) ([]domain.Doc, error)
	FindChildren(ctx context.Context, parentID string) ([]domain.Doc, error)
	BatchUpdateParent(ctx context.Context, ownerID string, ids []string, parentID *string) (int64, error)
	BatchDelete(ctx context.Context, ownerID string, ids []string) (int64, error)
}

type docRepositoryImpl struct {
	db *gorm.DB
}

func NewDocRepository(db *gorm.DB) DocRepository {
	return &docRepositoryImpl{db: db}
}

func (r *docRepositoryImpl) CreateDoc(ctx context.Context, doc *domain.Doc) error {
	return r.db.WithContext(ctx).Create(doc).Error
}

func (r *docRepositoryImpl) FindByID(ctx context.Context, id string) (*domain.Doc, error) {
	var doc domain.Doc
	trimmed := strings.TrimPrefix(id, "doc-")
	withDoc := "doc-" + trimmed
	candidates := []string{id, trimmed, withDoc}

	// Query primary key first so DB uses PK index, then fall back to unique slug index.
	err := r.db.WithContext(ctx).Where("id IN ?", candidates).First(&doc).Error
	if err == nil {
		return &doc, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}

	err = r.db.WithContext(ctx).Where("slug IN ?", candidates).First(&doc).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	return &doc, err
}

func (r *docRepositoryImpl) FindBySlug(ctx context.Context, slug string) (*domain.Doc, error) {
	var doc domain.Doc
	err := r.db.WithContext(ctx).Where("slug = ?", slug).First(&doc).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	return &doc, err
}

// FindBySlugAndOwner finds a doc by exact slug scoped to a specific owner.
// Returns (nil, nil) when not found so callers can distinguish "not found" from errors.
func (r *docRepositoryImpl) FindBySlugAndOwner(ctx context.Context, slug, ownerID string) (*domain.Doc, error) {
	var doc domain.Doc
	err := r.db.WithContext(ctx).Where("slug = ? AND owner_id = ?", slug, ownerID).First(&doc).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	return &doc, err
}

func (r *docRepositoryImpl) UpdateDoc(ctx context.Context, doc *domain.Doc) error {
	return r.db.WithContext(ctx).Save(doc).Error
}

func (r *docRepositoryImpl) UpdateDocFields(ctx context.Context, id string, fields map[string]interface{}) error {
	if len(fields) == 0 {
		return nil
	}
	return r.db.WithContext(ctx).Model(&domain.Doc{}).Where("id = ?", id).Updates(fields).Error
}

func (r *docRepositoryImpl) DeleteDoc(ctx context.Context, id string) error {
	return r.db.WithContext(ctx).Where("id = ?", id).Delete(&domain.Doc{}).Error
}

func (r *docRepositoryImpl) ListDocs(ctx context.Context, ownerID string, parentID *string, page, pageSize int, search string) ([]domain.Doc, int64, error) {
	return r.ListDocsWithOptions(ctx, ownerID, parentID, page, pageSize, search, true)
}

func (r *docRepositoryImpl) ListDocsWithOptions(ctx context.Context, ownerID string, parentID *string, page, pageSize int, search string, includeContent bool) ([]domain.Doc, int64, error) {
	var docs []domain.Doc
	var total int64

	if page <= 0 {
		page = 1
	}
	if pageSize <= 0 {
		pageSize = 10
	}
	offset := (page - 1) * pageSize

	query := r.db.WithContext(ctx).Model(&domain.Doc{})
	if ownerID != "" {
		query = query.Where("owner_id = ?", ownerID)
	}

	if parentID != nil {
		if *parentID == "" {
			query = query.Where("parent_id IS NULL OR parent_id = ''")
		} else {
			query = query.Where("parent_id = ?", *parentID)
		}
	}

	if search != "" {
		like := "%" + search + "%"
		if includeContent {
			query = query.Where("title LIKE ? OR content LIKE ?", like, like)
		} else {
			query = query.Where("title LIKE ? OR slug LIKE ?", like, like)
		}
	}

	err := query.Count(&total).Error
	if err != nil {
		return nil, 0, err
	}

	selectQuery := query.Omit("yjs_state_vector")
	if !includeContent {
		selectQuery = selectQuery.Omit("content")
	}

	err = selectQuery.Offset(offset).Limit(pageSize).Order("is_pinned desc, is_starred desc, updated_at desc").Find(&docs).Error
	return docs, total, err
}

func (r *docRepositoryImpl) ListDocSummaries(ctx context.Context, ownerID string) ([]domain.Doc, error) {
	var docs []domain.Doc
	query := r.db.WithContext(ctx).Model(&domain.Doc{}).Omit("content", "yjs_state_vector")
	if ownerID != "" {
		query = query.Where("owner_id = ?", ownerID)
	}
	err := query.Order("is_pinned desc, is_starred desc, title asc").Find(&docs).Error
	return docs, err
}

func (r *docRepositoryImpl) ListAllDocs(ctx context.Context, ownerID string, since *time.Time) ([]domain.Doc, error) {
	var docs []domain.Doc
	query := r.db.WithContext(ctx).Model(&domain.Doc{})
	if ownerID != "" {
		query = query.Where("owner_id = ?", ownerID)
	}
	if since != nil {
		query = query.Where("updated_at > ?", *since)
	}
	err := query.Order("updated_at desc").Find(&docs).Error
	return docs, err
}

func (r *docRepositoryImpl) FindChildren(ctx context.Context, parentID string) ([]domain.Doc, error) {
	var docs []domain.Doc
	err := r.db.WithContext(ctx).Where("parent_id = ?", parentID).Order("title asc").Find(&docs).Error
	return docs, err
}

func (r *docRepositoryImpl) BatchUpdateParent(ctx context.Context, ownerID string, ids []string, parentID *string) (int64, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	var affected int64
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		q := tx.Model(&domain.Doc{}).Where("id IN ?", ids)
		if ownerID != "" {
			q = q.Where("owner_id = ?", ownerID)
		}
		res := q.Updates(map[string]interface{}{
			"parent_id":  parentID,
			"updated_at": time.Now(),
		})
		affected = res.RowsAffected
		return res.Error
	})
	return affected, err
}

func (r *docRepositoryImpl) BatchDelete(ctx context.Context, ownerID string, ids []string) (int64, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	var affected int64
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		q := tx.Where("id IN ?", ids)
		if ownerID != "" {
			q = q.Where("owner_id = ?", ownerID)
		}
		res := q.Delete(&domain.Doc{})
		affected = res.RowsAffected
		return res.Error
	})
	return affected, err
}
