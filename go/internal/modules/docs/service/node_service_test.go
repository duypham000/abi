package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"tomo-backend/internal/modules/docs/domain"
	"tomo-backend/internal/modules/docs/dto"
	"tomo-backend/internal/modules/docs/repository"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

func setupNodeTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("failed to open sqlite: %v", err)
	}
	if err := db.AutoMigrate(&domain.Folder{}, &domain.Doc{}, &domain.Canvas{}, &domain.Node{}); err != nil {
		t.Fatalf("failed to migrate: %v", err)
	}
	return db
}

func TestNodeService_SyncAndCycleCheck(t *testing.T) {
	db := setupNodeTestDB(t)
	repo := repository.NewNodeRepository(db)
	svc := NewNodeService(repo)
	ctx := context.Background()

	t1 := time.Date(2026, 12, 9, 10, 0, 0, 0, time.UTC).Format(time.RFC3339Nano)
	t2 := time.Date(2026, 12, 9, 10, 5, 0, 0, time.UTC).Format(time.RFC3339Nano)

	f1 := "folder-1"
	// Machine A syncs folder-1, child folder-2, and doc-1 inside folder-2
	res, err := svc.SyncNodes(ctx, "u1", dto.SyncNodesRequest{
		Nodes: []dto.NodeSyncItem{
			{ID: f1, Kind: "folder", Title: "Work", CreatedAt: t1, UpdatedAt: t1},
			{ID: "folder-2", ParentID: &f1, Kind: "folder", Title: "Q4", CreatedAt: t1, UpdatedAt: t1},
			{ID: "doc-1", ParentID: &f1, Kind: "doc", Title: "Spec", Content: "v1", CreatedAt: t1, UpdatedAt: t1},
		},
	})
	if err != nil {
		t.Fatalf("SyncNodes failed: %v", err)
	}
	if len(res.Items) != 3 {
		t.Fatalf("expected 3 nodes, got %d", len(res.Items))
	}

	// Cycle check: cannot move folder-1 into its descendant folder-2
	f2 := "folder-2"
	_, err = svc.BatchMoveNodes(ctx, "u1", dto.BatchMoveNodesRequest{
		IDs:      []string{f1},
		ParentID: &f2,
	})
	if !errors.Is(err, ErrNodeCycle) {
		t.Fatalf("expected ErrNodeCycle, got %v", err)
	}

	// LWW: newer update at t2 wins; stale update at t1 is ignored
	_, err = svc.SyncNodes(ctx, "u1", dto.SyncNodesRequest{
		Nodes: []dto.NodeSyncItem{
			{ID: f1, Kind: "folder", Title: "Projects", CreatedAt: t1, UpdatedAt: t2},
		},
	})
	if err != nil {
		t.Fatalf("SyncNodes t2 failed: %v", err)
	}
	resStale, err := svc.SyncNodes(ctx, "u1", dto.SyncNodesRequest{
		Nodes: []dto.NodeSyncItem{
			{ID: f1, Kind: "folder", Title: "Work", CreatedAt: t1, UpdatedAt: t1},
		},
	})
	if err != nil {
		t.Fatalf("SyncNodes stale failed: %v", err)
	}
	for _, it := range resStale.Items {
		if it.ID == f1 && it.Title != "Projects" {
			t.Fatalf("stale update overwrote newer title: %+v", it)
		}
	}
}

func TestMigrateLegacyToNodes_Idempotent(t *testing.T) {
	db := setupNodeTestDB(t)
	now := time.Now().UTC()

	fID := "fld-1"
	db.Create(&domain.Folder{ID: fID, OwnerID: "u1", Name: "Docs", CreatedAt: now, UpdatedAt: now})
	db.Create(&domain.Doc{ID: "d-1", OwnerID: "u1", ParentID: &fID, Title: "Hello", Slug: "doc-1", Content: "hi", Status: domain.DocStatusPublished, CreatedAt: now, UpdatedAt: now})
	db.Create(&domain.Canvas{ID: "c-1", OwnerID: "u1", Title: "Board", Slug: "canvas-1", Metadata: `{"folderId":"fld-1"}`, Scene: `{"elements":[]}`, Status: 1, CreatedAt: now, UpdatedAt: now})

	if err := MigrateLegacyToNodes(db); err != nil {
		t.Fatalf("MigrateLegacyToNodes first run failed: %v", err)
	}
	if err := MigrateLegacyToNodes(db); err != nil {
		t.Fatalf("MigrateLegacyToNodes second run failed: %v", err)
	}

	var count int64
	db.Model(&domain.Node{}).Count(&count)
	if count != 3 {
		t.Fatalf("expected 3 migrated nodes, got %d", count)
	}
}
