package service

import (
	"context"
	"testing"
	"time"

	"tomo-backend/internal/modules/docs/domain"
	"tomo-backend/internal/modules/docs/dto"
	"tomo-backend/internal/modules/docs/repository"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

func setupFolderTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("failed to open sqlite: %v", err)
	}
	if err := db.AutoMigrate(&domain.Folder{}); err != nil {
		t.Fatalf("failed to migrate folder: %v", err)
	}
	return db
}

func TestFolderService_SyncFolders_LWWAndMerge(t *testing.T) {
	db := setupFolderTestDB(t)
	repo := repository.NewFolderRepository(db)
	svc := NewFolderService(repo)
	ctx := context.Background()

	t1 := time.Date(2026, 12, 9, 10, 0, 0, 0, time.UTC).Format(time.RFC3339Nano)
	t2 := time.Date(2026, 12, 9, 10, 5, 0, 0, time.UTC).Format(time.RFC3339Nano)

	// Machine A pushes folder f1
	resA, err := svc.SyncFolders(ctx, "user-1", dto.SyncFoldersRequest{
		Folders: []dto.FolderSyncItem{
			{ID: "f1", Name: "Work", CreatedAt: t1, UpdatedAt: t1},
		},
	})
	if err != nil {
		t.Fatalf("SyncFolders A failed: %v", err)
	}
	if len(resA) != 1 || resA[0].Name != "Work" {
		t.Fatalf("unexpected resA: %+v", resA)
	}

	// Machine B (empty local) syncs and receives f1
	resB, err := svc.SyncFolders(ctx, "user-1", dto.SyncFoldersRequest{Folders: []dto.FolderSyncItem{}})
	if err != nil {
		t.Fatalf("SyncFolders B failed: %v", err)
	}
	if len(resB) != 1 || resB[0].ID != "f1" || resB[0].Name != "Work" {
		t.Fatalf("unexpected resB: %+v", resB)
	}

	// Machine A renames f1 at t2
	resA2, err := svc.SyncFolders(ctx, "user-1", dto.SyncFoldersRequest{
		Folders: []dto.FolderSyncItem{
			{ID: "f1", Name: "Projects", CreatedAt: t1, UpdatedAt: t2},
		},
	})
	if err != nil {
		t.Fatalf("SyncFolders A2 failed: %v", err)
	}
	if len(resA2) != 1 || resA2[0].Name != "Projects" {
		t.Fatalf("expected rename to Projects, got %+v", resA2)
	}

	// Stale update at t1 from Machine B must not overwrite t2
	resBStale, err := svc.SyncFolders(ctx, "user-1", dto.SyncFoldersRequest{
		Folders: []dto.FolderSyncItem{
			{ID: "f1", Name: "Work", CreatedAt: t1, UpdatedAt: t1},
		},
	})
	if err != nil {
		t.Fatalf("SyncFolders B stale failed: %v", err)
	}
	if len(resBStale) != 1 || resBStale[0].Name != "Projects" {
		t.Fatalf("stale update overwrote newer name: %+v", resBStale)
	}
}
