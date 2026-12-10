package service

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"sort"
	"strings"
	"time"

	docsDto "tomo-backend/internal/modules/docs/dto"
	"tomo-backend/internal/modules/github/domain"
)

const (
	NodesDirName       = "nodes"
	NodeSchemaVersion  = 2
	IndexFileName      = "index.json"
	TreeDocFileName    = "TREE.md"
)

// GitNodeFile is the canonical JSON envelope stored at nodes/<id>.json.
type GitNodeFile struct {
	SchemaVersion int             `json:"schema_version"`
	ID            string          `json:"id"`
	Kind          string          `json:"kind"`
	ParentID      *string         `json:"parent_id"`
	Title         string          `json:"title"`
	Slug          string          `json:"slug,omitempty"`
	Status        string          `json:"status,omitempty"`
	SortOrder     int             `json:"sort_order,omitempty"`
	Metadata      json.RawMessage `json:"metadata,omitempty"`
	Content       json.RawMessage `json:"content,omitempty"`
	ContentHash   string          `json:"content_hash,omitempty"`
	DeletedAt     *string         `json:"deleted_at,omitempty"`
	CreatedAt     string          `json:"created_at"`
	UpdatedAt     string          `json:"updated_at"`
}

func NodeGitPath(id string) string {
	return filepath.ToSlash(filepath.Join(NodesDirName, id+".json"))
}

func stringToRawJSON(s string) json.RawMessage {
	trimmed := strings.TrimSpace(s)
	if trimmed == "" {
		return nil
	}
	if json.Valid([]byte(trimmed)) {
		return json.RawMessage(trimmed)
	}
	b, _ := json.Marshal(s)
	return json.RawMessage(b)
}

func rawJSONToString(raw json.RawMessage) string {
	if len(raw) == 0 || string(raw) == "null" {
		return ""
	}
	var asStr string
	if err := json.Unmarshal(raw, &asStr); err == nil {
		return asStr
	}
	return string(raw)
}

func EncodeNodeToGitJSON(node docsDto.NodeDto) ([]byte, error) {
	file := GitNodeFile{
		SchemaVersion: NodeSchemaVersion,
		ID:            node.ID,
		Kind:          node.Kind,
		ParentID:      node.ParentID,
		Title:         node.Title,
		Slug:          node.Slug,
		Status:        node.Status,
		SortOrder:     node.SortOrder,
		Metadata:      stringToRawJSON(node.Metadata),
		Content:       stringToRawJSON(node.Content),
		ContentHash:   node.ContentHash,
		DeletedAt:     node.DeletedAt,
		CreatedAt:     node.CreatedAt,
		UpdatedAt:     node.UpdatedAt,
	}
	data, err := json.MarshalIndent(file, "", "  ")
	if err != nil {
		return nil, err
	}
	return append(data, '\n'), nil
}

func DecodeNodeFromGitJSON(data []byte, fallbackID string) (*GitNodeFile, error) {
	var file GitNodeFile
	if err := json.Unmarshal(data, &file); err != nil {
		return nil, err
	}
	if file.ID == "" {
		file.ID = fallbackID
	}
	if file.Kind == "" {
		file.Kind = "doc"
	}
	if file.Title == "" {
		if file.Kind == "folder" {
			file.Title = "Untitled Folder"
		} else {
			file.Title = file.ID
		}
	}
	return &file, nil
}

// DecodeLegacyFileToNode converts legacy docs/*.json or canvases/*.json into GitNodeFile.
func DecodeLegacyFileToNode(relPath string, data []byte, modTime time.Time) *GitNodeFile {
	norm := filepath.ToSlash(relPath)
	baseID := strings.TrimSuffix(filepath.Base(norm), ".json")
	kind := "doc"
	if strings.HasPrefix(norm, "canvases/") {
		kind = "canvas"
	}

	var raw map[string]json.RawMessage
	_ = json.Unmarshal(data, &raw)

	readStr := func(keys ...string) string {
		for _, k := range keys {
			if v, ok := raw[k]; ok {
				var s string
				if err := json.Unmarshal(v, &s); err == nil && s != "" {
					return s
				}
			}
		}
		return ""
	}

	id := readStr("backend_uuid", "backendUuid", "id")
	if id == "" {
		id = baseID
	}
	slug := readStr("slug")
	if slug == "" {
		slug = baseID
	}
	title := readStr("title")
	if title == "" {
		title = baseID
	}
	status := readStr("status")
	if status == "" {
		status = "PUBLISHED"
	}

	var parentID *string
	if pid := readStr("parent_id", "parentId"); pid != "" {
		parentID = &pid
	}

	metaRaw := raw["metadata"]
	if parentID == nil && len(metaRaw) > 0 {
		var metaObj struct {
			FolderID *string `json:"folderId"`
		}
		if err := json.Unmarshal(metaRaw, &metaObj); err == nil && metaObj.FolderID != nil && *metaObj.FolderID != "" {
			parentID = metaObj.FolderID
		}
	}

	var contentRaw json.RawMessage
	if kind == "canvas" {
		contentRaw = raw["scene"]
		if len(contentRaw) == 0 {
			contentRaw = raw["content"]
		}
	} else {
		contentRaw = raw["content"]
	}
	if len(contentRaw) == 0 && len(raw) == 0 {
		contentRaw = stringToRawJSON(string(data))
	}

	ts := modTime.UTC().Format(time.RFC3339Nano)
	return &GitNodeFile{
		SchemaVersion: NodeSchemaVersion,
		ID:            id,
		Kind:          kind,
		ParentID:      parentID,
		Title:         title,
		Slug:          slug,
		Status:        status,
		Metadata:      metaRaw,
		Content:       contentRaw,
		CreatedAt:     ts,
		UpdatedAt:     ts,
	}
}

func GitNodeFileToSyncItem(f *GitNodeFile) docsDto.NodeSyncItem {
	return docsDto.NodeSyncItem{
		ID:          f.ID,
		ParentID:    f.ParentID,
		Kind:        f.Kind,
		Title:       f.Title,
		Slug:        f.Slug,
		Status:      f.Status,
		SortOrder:   f.SortOrder,
		Metadata:    rawJSONToString(f.Metadata),
		Content:     rawJSONToString(f.Content),
		ContentHash: f.ContentHash,
		DeletedAt:   f.DeletedAt,
		CreatedAt:   f.CreatedAt,
		UpdatedAt:   f.UpdatedAt,
	}
}

// RenderTreeMarkdown builds a human-readable Markdown directory tree at .tomo/TREE.md.
func RenderTreeMarkdown(items []domain.ManifestItem) string {
	active := make([]domain.ManifestItem, 0, len(items))
	byID := make(map[string]domain.ManifestItem, len(items))
	for _, it := range items {
		if it.DeletedAt != nil {
			continue
		}
		active = append(active, it)
		byID[it.ID] = it
	}

	children := make(map[string][]domain.ManifestItem)
	var roots []domain.ManifestItem
	for _, it := range active {
		if it.ParentID != nil && *it.ParentID != "" {
			if _, ok := byID[*it.ParentID]; ok && *it.ParentID != it.ID {
				children[*it.ParentID] = append(children[*it.ParentID], it)
				continue
			}
		}
		roots = append(roots, it)
	}

	sortItems := func(list []domain.ManifestItem) {
		sort.Slice(list, func(i, j int) bool {
			ki := list[i].Kind
			if ki == "" {
				ki = list[i].Type
			}
			kj := list[j].Kind
			if kj == "" {
				kj = list[j].Type
			}
			if (ki == "folder") != (kj == "folder") {
				return ki == "folder"
			}
			return strings.ToLower(list[i].Title) < strings.ToLower(list[j].Title)
		})
	}

	var b strings.Builder
	b.WriteString("# Workspace Tree\n\n")
	b.WriteString("_Auto-generated from `.tomo/index.json`. Files are stored stably by node ID under `nodes/`._\n\n")

	var render func(list []domain.ManifestItem, depth int)
	render = func(list []domain.ManifestItem, depth int) {
		if depth > 24 {
			return
		}
		sortItems(list)
		indent := strings.Repeat("  ", depth)
		for _, it := range list {
			kind := it.Kind
			if kind == "" {
				kind = it.Type
			}
			icon := "📄"
			switch kind {
			case "folder":
				icon = "📁"
			case "canvas":
				icon = "🎨"
			case "note":
				icon = "📝"
			}
			if kind == "folder" {
				b.WriteString(fmt.Sprintf("%s- %s **%s**\n", indent, icon, it.Title))
				render(children[it.ID], depth+1)
			} else {
				b.WriteString(fmt.Sprintf("%s- %s [%s](../%s) _(%s)_\n", indent, icon, it.Title, it.Path, kind))
			}
		}
	}

	render(roots, 0)
	return b.String()
}
