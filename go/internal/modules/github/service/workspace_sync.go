package service

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	docsDto "tomo-backend/internal/modules/docs/dto"
	docsRepo "tomo-backend/internal/modules/docs/repository"
	docsService "tomo-backend/internal/modules/docs/service"
)

// WorkspaceSyncer bridges the GitHub workspace (disk files) and the unified nodes DB.
// It scans nodes/*.json (and legacy docs/*.json, canvases/*.json) and syncs all node
// kinds (folder, doc, canvas, and future types) via NodeService.SyncNodes.

func (s *gitHubService) syncWorkspaceToDBInternal(ctx context.Context, userID, repoPath string) error {
	if s.nodeService == nil && s.docsService == nil {
		return nil
	}

	manifest, err := s.manifestMgr.RebuildManifest(repoPath)
	if err != nil {
		manifest, err = s.manifestMgr.ReadManifest(repoPath)
		if err != nil {
			return fmt.Errorf("syncWorkspace: cannot read/rebuild manifest: %w", err)
		}
	}

	var syncErrors []string
	var nodeBatch []docsDto.NodeSyncItem

	for _, item := range manifest.Items {
		fullPath := filepath.Join(repoPath, filepath.FromSlash(item.Path))
		data, err := os.ReadFile(fullPath)
		if err != nil {
			syncErrors = append(syncErrors, fmt.Sprintf("read %s: %v", item.Path, err))
			continue
		}

		// 1. Unified Node path: sync all kinds into NodeService
		if s.nodeService != nil {
			var nodeFile *GitNodeFile
			if strings.HasPrefix(item.Path, NodesDirName+"/") {
				if parsed, parseErr := DecodeNodeFromGitJSON(data, item.ID); parseErr == nil {
					nodeFile = parsed
				}
			}
			if nodeFile == nil {
				nodeFile = DecodeLegacyFileToNode(item.Path, data, item.UpdatedAt)
			}
			nodeBatch = append(nodeBatch, GitNodeFileToSyncItem(nodeFile))
		}

		// 2. Legacy DocsService bridge (only for doc kind, never canvas/folder)
		kind := item.Kind
		if kind == "" {
			kind = item.Type
		}
		if s.docsService != nil && kind == "doc" {
			var rawDoc map[string]interface{}
			var title, gitSlug, backendID, status, contentStr string
			if err := json.Unmarshal(data, &rawDoc); err == nil {
				if t, ok := rawDoc["title"].(string); ok {
					title = t
				}
				if sl, ok := rawDoc["slug"].(string); ok {
					gitSlug = sl
				}
				if bu, ok := rawDoc["backend_uuid"].(string); ok {
					backendID = bu
				} else if bu, ok := rawDoc["backendUuid"].(string); ok {
					backendID = bu
				} else if idVal, ok := rawDoc["id"].(string); ok && len(idVal) > 10 {
					backendID = idVal
				}
				if st, ok := rawDoc["status"].(string); ok {
					status = st
				}
				if cVal, exists := rawDoc["content"]; exists {
					if cStr, ok := cVal.(string); ok {
						contentStr = cStr
					} else if cBytes, err := json.Marshal(cVal); err == nil {
						contentStr = string(cBytes)
					}
				}
			} else {
				contentStr = string(data)
			}

			if title == "" {
				title = strings.TrimSuffix(filepath.Base(item.Path), ".json")
			}
			if gitSlug == "" {
				gitSlug = strings.TrimSuffix(filepath.Base(item.Path), ".json")
			}
			if status == "" {
				status = "PUBLISHED"
			}

			_, _, syncErr := s.docsService.SyncFromGit(ctx, userID, docsDto.CreateDocFromGitRequest{
				Title:     title,
				Content:   contentStr,
				GitSlug:   gitSlug,
				BackendID: backendID,
				Status:    status,
			})
			if syncErr != nil {
				syncErrors = append(syncErrors, fmt.Sprintf("syncFromGit %s: %v", gitSlug, syncErr))
			}
		}
	}

	if s.nodeService != nil && len(nodeBatch) > 0 {
		if _, err := s.nodeService.SyncNodes(ctx, userID, docsDto.SyncNodesRequest{Nodes: nodeBatch}); err != nil {
			syncErrors = append(syncErrors, fmt.Sprintf("syncNodes: %v", err))
		}
	}

	if len(syncErrors) > 0 {
		return fmt.Errorf("syncWorkspace completed with %d error(s): %s", len(syncErrors), strings.Join(syncErrors[:min(3, len(syncErrors))], "; "))
	}
	return nil
}

// ExportNodesToWorkspace writes all DB nodes into nodes/<id>.json and rebuilds .tomo/index.json + .tomo/TREE.md.
func (s *gitHubService) ExportNodesToWorkspace(ctx context.Context, userID string) (int, error) {
	if s.nodeService == nil {
		return 0, fmt.Errorf("node service is not configured")
	}
	repoPath, _, err := s.getRepoPathOrActive(userID, "")
	if err != nil {
		return 0, err
	}

	lock := s.lockMgr.GetLock(repoPath)
	lock.Lock()
	defer lock.Unlock()

	nodes, err := s.nodeService.ListNodes(ctx, userID, docsRepo.NodeListFilter{
		IncludeDeleted: true,
		IncludeContent: true,
	})
	if err != nil {
		return 0, err
	}

	nodesDir := filepath.Join(repoPath, NodesDirName)
	if err := os.MkdirAll(nodesDir, 0755); err != nil {
		return 0, err
	}

	written := 0
	for _, n := range nodes {
		payload, err := EncodeNodeToGitJSON(n)
		if err != nil {
			continue
		}
		target := filepath.Join(nodesDir, n.ID+".json")
		if existing, err := os.ReadFile(target); err == nil && string(existing) == string(payload) {
			continue
		}
		if err := os.WriteFile(target, payload, 0644); err != nil {
			return written, err
		}
		written++
	}

	_, _ = s.manifestMgr.RebuildManifest(repoPath)
	return written, nil
}

// SyncWorkspaceToDB is the public entry-point used by the HTTP handler.
func (s *gitHubService) SyncWorkspaceToDB(ctx context.Context, userID string) error {
	repoPath, _, err := s.getRepoPathOrActive(userID, "")
	if err != nil {
		return err
	}
	return s.syncWorkspaceToDBInternal(ctx, userID, repoPath)
}

func (s *gitHubService) SetDocsService(ds docsService.DocsService) {
	s.docsService = ds
}

func (s *gitHubService) SetNodeService(ns docsService.NodeService) {
	s.nodeService = ns
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
