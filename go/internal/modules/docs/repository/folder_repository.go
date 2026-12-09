package repository

import (
	"context"
	"errors"

	"tomo-backend/internal/modules/docs/domain"

	"gorm.io/gorm"
)

type FolderRepository interface {
	ListByOwner(ctx context.Context, ownerID string) ([]domain.Folder, error)
	UpsertBatch(ctx context.Context, ownerID string, folders []domain.Folder) error
	DeleteForever(ctx context.Context, ownerID, id string) error
}

type folderRepositoryImpl struct {
	db *gorm.DB
}

func NewFolderRepository(db *gorm.DB) FolderRepository {
	return &folderRepositoryImpl{db: db}
}

func (r *folderRepositoryImpl) ListByOwner(ctx context.Context, ownerID string) ([]domain.Folder, error) {
	var folders []domain.Folder
	err := r.db.WithContext(ctx).
		Where("owner_id = ?", ownerID).
		Order("name ASC").
		Find(&folders).Error
	return folders, err
}

func (r *folderRepositoryImpl) UpsertBatch(ctx context.Context, ownerID string, folders []domain.Folder) error {
	if len(folders) == 0 {
		return nil
	}
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		for _, incoming := range folders {
			var existing domain.Folder
			err := tx.Where("id = ? AND owner_id = ?", incoming.ID, ownerID).First(&existing).Error
			if errors.Is(err, gorm.ErrRecordNotFound) {
				incoming.OwnerID = ownerID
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
				if err := tx.Model(&domain.Folder{}).
					Where("id = ? AND owner_id = ?", incoming.ID, ownerID).
					Updates(map[string]interface{}{
						"name":       incoming.Name,
						"parent_id":  incoming.ParentID,
						"deleted_at": incoming.DeletedAt,
						"updated_at": incoming.UpdatedAt,
					}).Error; err != nil {
					return err
				}
			}
		}
		return nil
	})
}

func (r *folderRepositoryImpl) DeleteForever(ctx context.Context, ownerID, id string) error {
	return r.db.WithContext(ctx).
		Where("id = ? AND owner_id = ?", id, ownerID).
		Delete(&domain.Folder{}).Error
}
