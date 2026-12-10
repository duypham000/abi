package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strings"
	"time"

	"tomo-backend/internal/modules/docs/domain"
	"tomo-backend/internal/modules/docs/dto"
	"tomo-backend/internal/modules/docs/repository"

	"github.com/google/uuid"
)

var (
	ErrNodeNotFound = errors.New("node not found")
	ErrNodeCycle    = errors.New("cannot move a node into itself or its descendant")
)

type NodeService interface {
	CreateNode(ctx context.Context, ownerID string, req dto.CreateNodeRequest) (*dto.NodeDto, error)
	GetNodeByID(ctx context.Context, ownerID, id string) (*dto.NodeDto, error)
	ListNodes(ctx context.Context, ownerID string, filter repository.NodeListFilter) ([]dto.NodeDto, error)
	GetNodeTree(ctx context.Context, ownerID string, includeDeleted bool) ([]dto.NodeTreeItem, error)
	UpdateNode(ctx context.Context, ownerID, id string, req dto.UpdateNodeRequest) (*dto.NodeDto, error)
	DeleteNode(ctx context.Context, ownerID, id string, forever bool) error
	BatchMoveNodes(ctx context.Context, ownerID string, req dto.BatchMoveNodesRequest) (int64, error)
	BatchDeleteNodes(ctx context.Context, ownerID string, req dto.BatchDeleteNodesRequest) (int64, error)
	SyncNodes(ctx context.Context, ownerID string, req dto.SyncNodesRequest) (*dto.SyncNodesResponse, error)
	UpsertFromLegacy(ctx context.Context, node domain.Node) error
}

type nodeServiceImpl struct {
	nodeRepo repository.NodeRepository
}

func NewNodeService(nodeRepo repository.NodeRepository) NodeService {
	return &nodeServiceImpl{nodeRepo: nodeRepo}
}

func ComputeNodeHash(kind, title, status, metadata, content string) string {
	h := sha256.New()
	h.Write([]byte(kind))
	h.Write([]byte{0})
	h.Write([]byte(title))
	h.Write([]byte{0})
	h.Write([]byte(status))
	h.Write([]byte{0})
	h.Write([]byte(metadata))
	h.Write([]byte{0})
	h.Write([]byte(content))
	return hex.EncodeToString(h.Sum(nil))
}

func normalizeNodeParent(id string, parentID *string) *string {
	if parentID == nil {
		return nil
	}
	trimmed := strings.TrimSpace(*parentID)
	if trimmed == "" || trimmed == id {
		return nil
	}
	return &trimmed
}

func (s *nodeServiceImpl) wouldCreateCycle(ctx context.Context, ownerID string, movingIDs []string, targetParentID *string) (bool, error) {
	if targetParentID == nil || strings.TrimSpace(*targetParentID) == "" {
		return false, nil
	}
	movingSet := make(map[string]struct{}, len(movingIDs))
	for _, id := range movingIDs {
		movingSet[id] = struct{}{}
	}
	target := strings.TrimSpace(*targetParentID)
	if _, ok := movingSet[target]; ok {
		return true, nil
	}

	all, err := s.nodeRepo.List(ctx, ownerID, repository.NodeListFilter{
		IncludeDeleted: true,
		IncludeContent: false,
	})
	if err != nil {
		return false, err
	}
	parentByID := make(map[string]*string, len(all))
	for i := range all {
		parentByID[all[i].ID] = all[i].ParentID
	}

	visited := make(map[string]struct{})
	curr := target
	for curr != "" {
		if _, seen := visited[curr]; seen {
			break
		}
		visited[curr] = struct{}{}
		if _, isMoving := movingSet[curr]; isMoving {
			return true, nil
		}
		p := parentByID[curr]
		if p == nil {
			break
		}
		curr = *p
	}
	return false, nil
}

func (s *nodeServiceImpl) CreateNode(ctx context.Context, ownerID string, req dto.CreateNodeRequest) (*dto.NodeDto, error) {
	id := strings.TrimSpace(req.ID)
	if id == "" {
		id = uuid.New().String()
	}
	kind := strings.ToLower(strings.TrimSpace(req.Kind))
	if kind == "" {
		kind = "doc"
	}
	title := strings.TrimSpace(req.Title)
	if title == "" {
		if kind == "folder" {
			title = "Untitled Folder"
		} else {
			title = "Untitled"
		}
	}
	status := strings.TrimSpace(req.Status)
	if status == "" {
		status = "DRAFT"
	}
	now := time.Now().UTC()
	parentID := normalizeNodeParent(id, req.ParentID)
	hash := ComputeNodeHash(kind, title, status, req.Metadata, req.Content)

	node := &domain.Node{
		ID:          id,
		OwnerID:     ownerID,
		ParentID:    parentID,
		Kind:        kind,
		Title:       title,
		Slug:        strings.TrimSpace(req.Slug),
		Status:      status,
		SortOrder:   req.SortOrder,
		Metadata:    req.Metadata,
		Content:     req.Content,
		ContentHash: hash,
		Version:     1,
		CreatedAt:   now,
		UpdatedAt:   now,
	}

	if err := s.nodeRepo.Create(ctx, node); err != nil {
		return nil, err
	}
	out := dto.ToNodeDto(node, true)
	return &out, nil
}

func (s *nodeServiceImpl) GetNodeByID(ctx context.Context, ownerID, id string) (*dto.NodeDto, error) {
	node, err := s.nodeRepo.FindByID(ctx, ownerID, id)
	if err != nil {
		return nil, err
	}
	if node == nil {
		node, err = s.nodeRepo.FindBySlug(ctx, ownerID, id)
		if err != nil {
			return nil, err
		}
	}
	if node == nil {
		return nil, ErrNodeNotFound
	}
	out := dto.ToNodeDto(node, true)
	return &out, nil
}

func (s *nodeServiceImpl) ListNodes(ctx context.Context, ownerID string, filter repository.NodeListFilter) ([]dto.NodeDto, error) {
	rows, err := s.nodeRepo.List(ctx, ownerID, filter)
	if err != nil {
		return nil, err
	}
	out := make([]dto.NodeDto, 0, len(rows))
	for i := range rows {
		out = append(out, dto.ToNodeDto(&rows[i], filter.IncludeContent))
	}
	return out, nil
}

func (s *nodeServiceImpl) GetNodeTree(ctx context.Context, ownerID string, includeDeleted bool) ([]dto.NodeTreeItem, error) {
	rows, err := s.nodeRepo.List(ctx, ownerID, repository.NodeListFilter{
		IncludeDeleted: includeDeleted,
		IncludeContent: false,
	})
	if err != nil {
		return nil, err
	}

	byID := make(map[string]dto.NodeDto, len(rows))
	childrenMap := make(map[string][]dto.NodeDto)
	var roots []dto.NodeDto

	for i := range rows {
		d := dto.ToNodeDto(&rows[i], false)
		byID[d.ID] = d
	}
	for i := range rows {
		d := byID[rows[i].ID]
		if d.ParentID == nil || *d.ParentID == "" {
			roots = append(roots, d)
			continue
		}
		if _, exists := byID[*d.ParentID]; !exists || *d.ParentID == d.ID {
			roots = append(roots, d)
			continue
		}
		childrenMap[*d.ParentID] = append(childrenMap[*d.ParentID], d)
	}

	var build func(n dto.NodeDto, depth int) dto.NodeTreeItem
	build = func(n dto.NodeDto, depth int) dto.NodeTreeItem {
		item := dto.NodeTreeItem{NodeDto: n}
		if depth > 32 {
			return item
		}
		for _, ch := range childrenMap[n.ID] {
			item.Children = append(item.Children, build(ch, depth+1))
		}
		return item
	}

	tree := make([]dto.NodeTreeItem, 0, len(roots))
	for _, r := range roots {
		tree = append(tree, build(r, 0))
	}
	return tree, nil
}

func (s *nodeServiceImpl) UpdateNode(ctx context.Context, ownerID, id string, req dto.UpdateNodeRequest) (*dto.NodeDto, error) {
	node, err := s.nodeRepo.FindByID(ctx, ownerID, id)
	if err != nil {
		return nil, err
	}
	if node == nil {
		return nil, ErrNodeNotFound
	}

	fields := map[string]interface{}{}
	if req.ParentID != nil {
		nextParent := normalizeNodeParent(node.ID, *req.ParentID)
		hasCycle, err := s.wouldCreateCycle(ctx, ownerID, []string{node.ID}, nextParent)
		if err != nil {
			return nil, err
		}
		if hasCycle {
			return nil, ErrNodeCycle
		}
		node.ParentID = nextParent
		fields["parent_id"] = nextParent
	}
	if req.Title != nil {
		node.Title = strings.TrimSpace(*req.Title)
		fields["title"] = node.Title
	}
	if req.Slug != nil {
		node.Slug = strings.TrimSpace(*req.Slug)
		fields["slug"] = node.Slug
	}
	if req.Status != nil {
		node.Status = strings.TrimSpace(*req.Status)
		fields["status"] = node.Status
	}
	if req.SortOrder != nil {
		node.SortOrder = *req.SortOrder
		fields["sort_order"] = node.SortOrder
	}
	if req.Metadata != nil {
		node.Metadata = *req.Metadata
		fields["metadata"] = node.Metadata
	}
	if req.Content != nil {
		node.Content = *req.Content
		fields["content"] = node.Content
	}
	if req.DeletedAt != nil {
		node.DeletedAt = parseNullableTime(*req.DeletedAt)
		fields["deleted_at"] = node.DeletedAt
	}

	node.ContentHash = ComputeNodeHash(node.Kind, node.Title, node.Status, node.Metadata, node.Content)
	node.Version++
	node.UpdatedAt = time.Now().UTC()
	fields["content_hash"] = node.ContentHash
	fields["version"] = node.Version
	fields["updated_at"] = node.UpdatedAt

	if err := s.nodeRepo.UpdateFields(ctx, ownerID, node.ID, fields); err != nil {
		return nil, err
	}
	out := dto.ToNodeDto(node, true)
	return &out, nil
}

func (s *nodeServiceImpl) DeleteNode(ctx context.Context, ownerID, id string, forever bool) error {
	if forever {
		_, err := s.nodeRepo.BatchDeleteForever(ctx, ownerID, []string{id})
		return err
	}
	_, err := s.nodeRepo.BatchSoftDelete(ctx, ownerID, []string{id}, time.Now().UTC())
	return err
}

func (s *nodeServiceImpl) BatchMoveNodes(ctx context.Context, ownerID string, req dto.BatchMoveNodesRequest) (int64, error) {
	if len(req.IDs) == 0 {
		return 0, nil
	}
	var target *string
	if req.ParentID != nil && strings.TrimSpace(*req.ParentID) != "" {
		t := strings.TrimSpace(*req.ParentID)
		target = &t
	}
	hasCycle, err := s.wouldCreateCycle(ctx, ownerID, req.IDs, target)
	if err != nil {
		return 0, err
	}
	if hasCycle {
		return 0, ErrNodeCycle
	}
	return s.nodeRepo.BatchMove(ctx, ownerID, req.IDs, target, time.Now().UTC())
}

func (s *nodeServiceImpl) BatchDeleteNodes(ctx context.Context, ownerID string, req dto.BatchDeleteNodesRequest) (int64, error) {
	if req.Forever {
		return s.nodeRepo.BatchDeleteForever(ctx, ownerID, req.IDs)
	}
	return s.nodeRepo.BatchSoftDelete(ctx, ownerID, req.IDs, time.Now().UTC())
}

func (s *nodeServiceImpl) SyncNodes(ctx context.Context, ownerID string, req dto.SyncNodesRequest) (*dto.SyncNodesResponse, error) {
	if len(req.Nodes) > 0 {
		entities := make([]domain.Node, 0, len(req.Nodes))
		for _, item := range req.Nodes {
			id := strings.TrimSpace(item.ID)
			if id == "" {
				continue
			}
			kind := strings.ToLower(strings.TrimSpace(item.Kind))
			if kind == "" {
				kind = "doc"
			}
			title := strings.TrimSpace(item.Title)
			if title == "" {
				if kind == "folder" {
					title = "Untitled Folder"
				} else {
					title = "Untitled"
				}
			}
			status := strings.TrimSpace(item.Status)
			if status == "" {
				status = "DRAFT"
			}
			hash := strings.TrimSpace(item.ContentHash)
			if hash == "" {
				hash = ComputeNodeHash(kind, title, status, item.Metadata, item.Content)
			}
			entities = append(entities, domain.Node{
				ID:          id,
				OwnerID:     ownerID,
				ParentID:    normalizeNodeParent(id, item.ParentID),
				Kind:        kind,
				Title:       title,
				Slug:        strings.TrimSpace(item.Slug),
				Status:      status,
				SortOrder:   item.SortOrder,
				Metadata:    item.Metadata,
				Content:     item.Content,
				ContentHash: hash,
				DeletedAt:   parseNullableTime(item.DeletedAt),
				CreatedAt:   parseTimeOrNow(item.CreatedAt),
				UpdatedAt:   parseTimeOrNow(item.UpdatedAt),
			})
		}
		if err := s.nodeRepo.UpsertBatchLWW(ctx, ownerID, entities); err != nil {
			return nil, err
		}
	}

	var since *time.Time
	if req.Since != nil && strings.TrimSpace(*req.Since) != "" {
		since = parseNullableTime(req.Since)
	}
	rows, err := s.nodeRepo.List(ctx, ownerID, repository.NodeListFilter{
		IncludeDeleted: true,
		IncludeContent: true,
		Since:          since,
	})
	if err != nil {
		return nil, err
	}
	items := make([]dto.NodeDto, 0, len(rows))
	for i := range rows {
		items = append(items, dto.ToNodeDto(&rows[i], true))
	}
	return &dto.SyncNodesResponse{
		Items:      items,
		ServerTime: time.Now().UTC().Format(time.RFC3339Nano),
	}, nil
}

func (s *nodeServiceImpl) UpsertFromLegacy(ctx context.Context, node domain.Node) error {
	if node.ID == "" || node.OwnerID == "" {
		return nil
	}
	if node.ContentHash == "" {
		node.ContentHash = ComputeNodeHash(node.Kind, node.Title, node.Status, node.Metadata, node.Content)
	}
	if node.UpdatedAt.IsZero() {
		node.UpdatedAt = time.Now().UTC()
	}
	if node.CreatedAt.IsZero() {
		node.CreatedAt = node.UpdatedAt
	}
	return s.nodeRepo.UpsertBatchLWW(ctx, node.OwnerID, []domain.Node{node})
}
