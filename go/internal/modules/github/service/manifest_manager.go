package service

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"tomo-backend/internal/modules/github/domain"
)

const (
	ManifestDirName  = ".tomo"
	ManifestFileName = "manifest.json"
)

type ManifestManager struct {
	mu sync.RWMutex
}

func NewManifestManager() *ManifestManager {
	return &ManifestManager{}
}

func (mm *ManifestManager) getManifestPath(repoPath string) string {
	return filepath.Join(repoPath, ManifestDirName, ManifestFileName)
}

func (mm *ManifestManager) getIndexPath(repoPath string) string {
	return filepath.Join(repoPath, ManifestDirName, IndexFileName)
}

func (mm *ManifestManager) getTreeDocPath(repoPath string) string {
	return filepath.Join(repoPath, ManifestDirName, TreeDocFileName)
}

func (mm *ManifestManager) ReadManifest(repoPath string) (*domain.WorkspaceManifest, error) {
	mm.mu.RLock()
	defer mm.mu.RUnlock()

	// Prefer v2 .tomo/index.json, fallback to legacy .tomo/manifest.json
	data, err := os.ReadFile(mm.getIndexPath(repoPath))
	if err != nil {
		data, err = os.ReadFile(mm.getManifestPath(repoPath))
	}
	if err != nil {
		if os.IsNotExist(err) {
			return mm.rebuildManifestNoLock(repoPath)
		}
		return nil, err
	}

	var m domain.WorkspaceManifest
	if err := json.Unmarshal(data, &m); err != nil {
		return mm.rebuildManifestNoLock(repoPath)
	}
	if m.Items == nil {
		m.Items = []domain.ManifestItem{}
	}
	return &m, nil
}

func (mm *ManifestManager) WriteManifest(repoPath string, m *domain.WorkspaceManifest) error {
	mm.mu.Lock()
	defer mm.mu.Unlock()

	return mm.writeManifestNoLock(repoPath, m)
}

func (mm *ManifestManager) writeManifestNoLock(repoPath string, m *domain.WorkspaceManifest) error {
	dir := filepath.Join(repoPath, ManifestDirName)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}

	m.Version = "2.0"
	m.UpdatedAt = time.Now()
	counts := make(map[string]int)
	for i := range m.Items {
		k := m.Items[i].Kind
		if k == "" {
			k = m.Items[i].Type
		}
		if k == "" {
			k = "doc"
		}
		m.Items[i].Kind = k
		m.Items[i].Type = k
		if m.Items[i].DeletedAt == nil {
			counts[k]++
		}
	}
	m.CountsByKind = counts
	m.TotalDocs = counts["doc"]
	m.TotalCanvases = counts["canvas"]

	data, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')
	if err := os.WriteFile(mm.getIndexPath(repoPath), data, 0644); err != nil {
		return err
	}
	// Keep legacy manifest.json and human-readable TREE.md in sync
	_ = os.WriteFile(mm.getManifestPath(repoPath), data, 0644)
	_ = os.WriteFile(mm.getTreeDocPath(repoPath), []byte(RenderTreeMarkdown(m.Items)), 0644)
	return nil
}

func (mm *ManifestManager) UpdateItem(repoPath string, item domain.ManifestItem) error {
	mm.mu.Lock()
	defer mm.mu.Unlock()

	p := mm.getManifestPath(repoPath)
	m := &domain.WorkspaceManifest{
		Version: "1.0",
		Items:   []domain.ManifestItem{},
	}
	if data, err := os.ReadFile(p); err == nil {
		_ = json.Unmarshal(data, m)
	}

	normalizedPath := filepath.ToSlash(filepath.Clean(item.Path))
	item.Path = normalizedPath
	if item.UpdatedAt.IsZero() {
		item.UpdatedAt = time.Now()
	}

	found := false
	for i, it := range m.Items {
		if it.Path == normalizedPath {
			m.Items[i] = item
			found = true
			break
		}
	}
	if !found {
		m.Items = append(m.Items, item)
	}

	return mm.writeManifestNoLock(repoPath, m)
}

func (mm *ManifestManager) UpdateItemsBatch(repoPath string, items []domain.ManifestItem) error {
	if len(items) == 0 {
		return nil
	}
	mm.mu.Lock()
	defer mm.mu.Unlock()

	p := mm.getManifestPath(repoPath)
	m := &domain.WorkspaceManifest{
		Version: "1.0",
		Items:   []domain.ManifestItem{},
	}
	if data, err := os.ReadFile(p); err == nil {
		_ = json.Unmarshal(data, m)
	}

	indexByPath := make(map[string]int, len(m.Items))
	for i, it := range m.Items {
		indexByPath[it.Path] = i
	}

	now := time.Now()
	for _, item := range items {
		normalizedPath := filepath.ToSlash(filepath.Clean(item.Path))
		item.Path = normalizedPath
		if item.UpdatedAt.IsZero() {
			item.UpdatedAt = now
		}
		if idx, exists := indexByPath[normalizedPath]; exists {
			m.Items[idx] = item
		} else {
			indexByPath[normalizedPath] = len(m.Items)
			m.Items = append(m.Items, item)
		}
	}

	return mm.writeManifestNoLock(repoPath, m)
}

func (mm *ManifestManager) RemoveItem(repoPath, relPath string) error {
	mm.mu.Lock()
	defer mm.mu.Unlock()

	p := mm.getManifestPath(repoPath)
	data, err := os.ReadFile(p)
	if err != nil {
		return nil
	}

	var m domain.WorkspaceManifest
	if err := json.Unmarshal(data, &m); err != nil {
		return nil
	}

	normalizedPath := filepath.ToSlash(filepath.Clean(relPath))
	var newItems []domain.ManifestItem
	for _, it := range m.Items {
		if it.Path != normalizedPath {
			newItems = append(newItems, it)
		}
	}
	m.Items = newItems
	return mm.writeManifestNoLock(repoPath, &m)
}

func (mm *ManifestManager) RebuildManifest(repoPath string) (*domain.WorkspaceManifest, error) {
	mm.mu.Lock()
	defer mm.mu.Unlock()

	return mm.rebuildManifestNoLock(repoPath)
}

func (mm *ManifestManager) rebuildManifestNoLock(repoPath string) (*domain.WorkspaceManifest, error) {
	manifest := &domain.WorkspaceManifest{
		Version:   "2.0",
		UpdatedAt: time.Now(),
		Items:     []domain.ManifestItem{},
	}
	seenIDs := make(map[string]struct{})

	// 1. Scan unified nodes/*.json (supports folder, doc, canvas, and any future kind)
	nodesDir := filepath.Join(repoPath, NodesDirName)
	if entries, err := os.ReadDir(nodesDir); err == nil {
		for _, e := range entries {
			if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
				continue
			}
			filePath := filepath.Join(nodesDir, e.Name())
			info, err := e.Info()
			if err != nil {
				continue
			}
			relPath := filepath.ToSlash(filepath.Join(NodesDirName, e.Name()))
			fallbackID := strings.TrimSuffix(e.Name(), ".json")
			data, err := os.ReadFile(filePath)
			if err != nil {
				continue
			}
			nodeFile, err := DecodeNodeFromGitJSON(data, fallbackID)
			if err != nil {
				continue
			}
			var deletedAt *time.Time
			if nodeFile.DeletedAt != nil && strings.TrimSpace(*nodeFile.DeletedAt) != "" {
				if t, parseErr := time.Parse(time.RFC3339Nano, *nodeFile.DeletedAt); parseErr == nil {
					deletedAt = &t
				} else if t, parseErr := time.Parse(time.RFC3339, *nodeFile.DeletedAt); parseErr == nil {
					deletedAt = &t
				}
			}
			updatedAt := info.ModTime()
			if t, parseErr := time.Parse(time.RFC3339Nano, nodeFile.UpdatedAt); parseErr == nil {
				updatedAt = t
			} else if t, parseErr := time.Parse(time.RFC3339, nodeFile.UpdatedAt); parseErr == nil {
				updatedAt = t
			}
			seenIDs[nodeFile.ID] = struct{}{}
			manifest.Items = append(manifest.Items, domain.ManifestItem{
				ID:          nodeFile.ID,
				Type:        nodeFile.Kind,
				Kind:        nodeFile.Kind,
				ParentID:    nodeFile.ParentID,
				Path:        relPath,
				Title:       nodeFile.Title,
				Slug:        nodeFile.Slug,
				ContentHash: nodeFile.ContentHash,
				Size:        info.Size(),
				DeletedAt:   deletedAt,
				UpdatedAt:   updatedAt,
			})
		}
	}

	// 2. Fallback scan for legacy docs/*.json and canvases/*.json
	scanLegacyDir := func(subDir, itemType string) {
		fullSub := filepath.Join(repoPath, subDir)
		entries, err := os.ReadDir(fullSub)
		if err != nil {
			return
		}
		for _, e := range entries {
			if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
				continue
			}
			filePath := filepath.Join(fullSub, e.Name())
			info, err := e.Info()
			if err != nil {
				continue
			}
			relPath := filepath.ToSlash(filepath.Join(subDir, e.Name()))
			data, err := os.ReadFile(filePath)
			if err != nil {
				continue
			}
			nodeFile := DecodeLegacyFileToNode(relPath, data, info.ModTime())
			if _, exists := seenIDs[nodeFile.ID]; exists {
				continue
			}
			seenIDs[nodeFile.ID] = struct{}{}
			manifest.Items = append(manifest.Items, domain.ManifestItem{
				ID:        nodeFile.ID,
				Type:      itemType,
				Kind:      itemType,
				ParentID:  nodeFile.ParentID,
				Path:      relPath,
				Title:     nodeFile.Title,
				Slug:      nodeFile.Slug,
				Size:      info.Size(),
				UpdatedAt: info.ModTime(),
			})
		}
	}

	scanLegacyDir("docs", "doc")
	scanLegacyDir("canvases", "canvas")

	_ = mm.writeManifestNoLock(repoPath, manifest)
	return manifest, nil
}
