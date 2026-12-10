package domain

import "time"

type Folder struct {
	ID        string     `gorm:"primaryKey;type:varchar(64)" json:"id"`
	OwnerID   string     `gorm:"type:varchar(36);not null;index" json:"owner_id"`
	Name      string     `gorm:"type:varchar(255);not null" json:"name"`
	ParentID  *string    `gorm:"type:varchar(64);index" json:"parent_id"`
	DeletedAt *time.Time `gorm:"index" json:"deleted_at"`
	CreatedAt time.Time  `json:"created_at"`
	UpdatedAt time.Time  `gorm:"index" json:"updated_at"`
}
