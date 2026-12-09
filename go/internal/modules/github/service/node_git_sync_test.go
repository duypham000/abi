package service

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	docsDto "tomo-backend/internal/modules/docs/dto"
)

func TestNodeGitCodecAndManifestV2(t *testing.T) {
	repoDir := t.TempDir()
	nodesDir := filepath.Join(repoDir, NodesDirName)
	if err := os.MkdirAll(nodesDir, 0755); err != nil {
		t.Fatalf("mkdir nodes: %v", err)
	}

	now := time.Now().UTC().Format(time.RFC3339Nano)
	fID := "folder-root-1"
	folderBytes, err := EncodeNodeToGitJSON(docsDto.NodeDto{
		ID:        fID,
		Kind:      "folder",
		Title:     "Engineering",
		Status:    "PUBLISHED",
		CreatedAt: now,
		UpdatedAt: now,
	})
	if err != nil {
		t.Fatalf("encode folder: %v", err)
	}
	if err := os.WriteFile(filepath.Join(nodesDir, fID+".json"), folderBytes, 0644); err != nil {
		t.Fatalf("write folder: %v", err)
	}

	docBytes, err := EncodeNodeToGitJSON(docsDto.NodeDto{
		ID:        "doc-abc",
		ParentID:  &fID,
		Kind:      "doc",
		Title:     "RFC 01",
		Slug:      "doc-101",
		Status:    "PUBLISHED",
		Content:   `[{"type":"paragraph"}]`,
		CreatedAt: now,
		UpdatedAt: now,
	})
	if err != nil {
		t.Fatalf("encode doc: %v", err)
	}
	if err := os.WriteFile(filepath.Join(nodesDir, "doc-abc.json"), docBytes, 0644); err != nil {
		t.Fatalf("write doc: %v", err)
	}

	// Also add a legacy canvas file to verify fallback scan
	legacyCanvases := filepath.Join(repoDir, "canvases")
	_ = os.MkdirAll(legacyCanvases, 0755)
	_ = os.WriteFile(filepath.Join(legacyCanvases, "canvas-7.json"), []byte(`{"id":"canvas-7","title":"System Map","scene":{"elements":[]}}`), 0644)

	mm := NewManifestManager()
	manifest, err := mm.RebuildManifest(repoDir)
	if err != nil {
		t.Fatalf("RebuildManifest failed: %v", err)
	}
	if manifest.Version != "2.0" {
		t.Fatalf("expected version 2.0, got %s", manifest.Version)
	}
	if len(manifest.Items) != 3 {
		t.Fatalf("expected 3 items (folder + doc + legacy canvas), got %d", len(manifest.Items))
	}
	if manifest.CountsByKind["folder"] != 1 || manifest.CountsByKind["doc"] != 1 || manifest.CountsByKind["canvas"] != 1 {
		t.Fatalf("unexpected counts_by_kind: %+v", manifest.CountsByKind)
	}

	treeBytes, err := os.ReadFile(filepath.Join(repoDir, ManifestDirName, TreeDocFileName))
	if err != nil {
		t.Fatalf("expected .tomo/TREE.md to be generated: %v", err)
	}
	treeStr := string(treeBytes)
	if !strings.Contains(treeStr, "Engineering") || !strings.Contains(treeStr, "RFC 01") {
		t.Fatalf("TREE.md missing expected entries:\n%s", treeStr)
	}
}
