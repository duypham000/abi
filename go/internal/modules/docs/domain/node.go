package domain

import "time"

// Node is the unified hierarchical entity for folders, docs, canvases, and any future node kind.
type Node struct {
	ID          string     `gorm:"primaryKey;type:varchar(64)" json:"id"`
	OwnerID     string     `gorm:"type:varchar(36);not null;index:idx_nodes_owner_parent,priority:1;index:idx_nodes_owner_updated,priority:1" json:"owner_id"`
	ParentID    *string    `gorm:"type:varchar(64);index:idx_nodes_owner_parent,priority:2" json:"parent_id"`
	Kind        string     `gorm:"type:varchar(32);not null;index" json:"kind"` // "folder", "doc", "canvas", "note", ...
	Title       string     `gorm:"type:varchar(255);not null" json:"title"`
	Slug        string     `gorm:"type:varchar(255);index" json:"slug"`
	Status      string     `gorm:"type:varchar(32);default:'DRAFT'" json:"status"`
	SortOrder   int        `gorm:"default:0" json:"sort_order"`
	Metadata    string     `gorm:"type:text" json:"metadata"`
	Content     string     `gorm:"type:text" json:"content"`
	ContentHash string     `gorm:"type:varchar(64)" json:"content_hash"`
	Version     int64      `gorm:"default:1" json:"version"`
	DeletedAt   *time.Time `gorm:"index" json:"deleted_at"`
	CreatedAt   time.Time  `json:"created_at"`
	UpdatedAt   time.Time  `gorm:"index:idx_nodes_owner_updated,priority:2" json:"updated_at"`
}
