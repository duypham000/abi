package service

import (
	"context"
	"errors"
	"time"

	"tomo-backend/internal/infrastructure/response"
	"tomo-backend/internal/modules/docs/domain"
	"tomo-backend/internal/modules/docs/dto"
	"tomo-backend/internal/modules/docs/repository"

	"github.com/google/uuid"
)

const (
	defaultCanvasScene    = `{"elements":[],"appState":{},"files":{}}`
	defaultCanvasMetadata = `{"starred":false,"tags":[],"thumbnail":null}`
)

var (
	ErrCanvasNotFound = errors.New("canvas not found")
)

type CanvasService interface {
	CreateCanvas(ctx context.Context, ownerID string, req dto.CreateCanvasRequest) (*dto.CanvasDto, error)
	GetCanvasByID(ctx context.Context, id string) (*dto.CanvasDto, error)
	UpdateCanvas(ctx context.Context, id, userID string, req dto.UpdateCanvasRequest) (*dto.CanvasDto, error)
	DeleteCanvas(ctx context.Context, id, userID string) error
	ListCanvases(ctx context.Context, ownerID string, page, pageSize int, search string) (*response.PageResponse, error)
	ListCanvasesWithOptions(ctx context.Context, ownerID string, page, pageSize int, search string, includeScene bool) (*response.PageResponse, error)
	BatchUpdateMetadata(ctx context.Context, ownerID string, items []dto.BatchCanvasMetadataItem) (int64, error)
	BatchDeleteCanvases(ctx context.Context, ownerID string, ids []string) (int64, error)
	GetSnapshotBinary(ctx context.Context, id string) ([]byte, error)
	SaveSnapshotBinary(ctx context.Context, id string, updateBlob []byte, stateVectorB64 string) error
	GetStateVectorBinary(ctx context.Context, id string) ([]byte, error)
	SetNodeService(ns NodeService)
}

type canvasServiceImpl struct {
	canvasRepo  repository.CanvasRepository
	nodeService NodeService
}

func NewCanvasService(canvasRepo repository.CanvasRepository) CanvasService {
	return &canvasServiceImpl{canvasRepo: canvasRepo}
}

func (s *canvasServiceImpl) SetNodeService(ns NodeService) {
	s.nodeService = ns
}

func (s *canvasServiceImpl) mirrorCanvasToNode(ctx context.Context, c *domain.Canvas) {
	if s.nodeService == nil || c == nil {
		return
	}
	status := "DRAFT"
	if c.Status == 1 {
		status = "PUBLISHED"
	}
	_ = s.nodeService.UpsertFromLegacy(ctx, domain.Node{
		ID:        c.ID,
		OwnerID:   c.OwnerID,
		ParentID:  extractFolderIDFromMetadata(c.Metadata),
		Kind:      "canvas",
		Title:     c.Title,
		Slug:      c.Slug,
		Status:    status,
		Metadata:  c.Metadata,
		Content:   c.Scene,
		CreatedAt: c.CreatedAt,
		UpdatedAt: c.UpdatedAt,
	})
}

func (s *canvasServiceImpl) CreateCanvas(ctx context.Context, ownerID string, req dto.CreateCanvasRequest) (*dto.CanvasDto, error) {
	canvasID := uuid.New().String()
	slug := generateSlug(req.Title) + "-" + canvasID[:8]

	scene := req.Scene
	if scene == "" {
		scene = defaultCanvasScene
	}
	metadata := req.Metadata
	if metadata == "" {
		metadata = defaultCanvasMetadata
	}
	status := 1
	if req.Status != nil {
		status = *req.Status
	}

	canvas := &domain.Canvas{
		ID:       canvasID,
		Title:    req.Title,
		Slug:     slug,
		Scene:    scene,
		Metadata: metadata,
		Status:   status,
		OwnerID:  ownerID,
	}

	if err := s.canvasRepo.CreateCanvas(ctx, canvas); err != nil {
		return nil, err
	}
	s.mirrorCanvasToNode(ctx, canvas)

	result := dto.ToCanvasDto(canvas)
	return &result, nil
}

func (s *canvasServiceImpl) GetCanvasByID(ctx context.Context, id string) (*dto.CanvasDto, error) {
	canvas, err := s.canvasRepo.FindByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if canvas == nil {
		return nil, ErrCanvasNotFound
	}
	result := dto.ToCanvasDto(canvas)
	return &result, nil
}

func (s *canvasServiceImpl) UpdateCanvas(ctx context.Context, id, _ string, req dto.UpdateCanvasRequest) (*dto.CanvasDto, error) {
	canvas, err := s.canvasRepo.FindByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if canvas == nil {
		return nil, ErrCanvasNotFound
	}

	fields := map[string]interface{}{}
	if req.Title != nil {
		canvas.Title = *req.Title
		canvas.Slug = generateSlug(canvas.Title) + "-" + canvas.ID[:8]
		fields["title"] = canvas.Title
		fields["slug"] = canvas.Slug
	}
	if req.Scene != nil {
		canvas.Scene = *req.Scene
		fields["scene"] = canvas.Scene
	}
	if req.Metadata != nil {
		canvas.Metadata = *req.Metadata
		fields["metadata"] = canvas.Metadata
	}
	if req.Status != nil {
		canvas.Status = *req.Status
		fields["status"] = canvas.Status
	}

	canvas.UpdatedAt = time.Now()
	fields["updated_at"] = canvas.UpdatedAt
	if err := s.canvasRepo.UpdateCanvasFields(ctx, canvas.ID, fields); err != nil {
		return nil, err
	}
	s.mirrorCanvasToNode(ctx, canvas)

	result := dto.ToCanvasDto(canvas)
	return &result, nil
}

func (s *canvasServiceImpl) DeleteCanvas(ctx context.Context, id, _ string) error {
	canvas, err := s.canvasRepo.FindByID(ctx, id)
	if err != nil {
		return err
	}
	if canvas == nil {
		return ErrCanvasNotFound
	}
	return s.canvasRepo.DeleteCanvas(ctx, canvas.ID)
}

func (s *canvasServiceImpl) ListCanvases(ctx context.Context, ownerID string, page, pageSize int, search string) (*response.PageResponse, error) {
	return s.ListCanvasesWithOptions(ctx, ownerID, page, pageSize, search, true)
}

func (s *canvasServiceImpl) ListCanvasesWithOptions(ctx context.Context, ownerID string, page, pageSize int, search string, includeScene bool) (*response.PageResponse, error) {
	canvases, total, err := s.canvasRepo.ListCanvasesWithOptions(ctx, ownerID, page, pageSize, search, includeScene)
	if err != nil {
		return nil, err
	}

	items := make([]dto.CanvasDto, 0, len(canvases))
	for i := range canvases {
		items = append(items, dto.ToCanvasDto(&canvases[i]))
	}

	if page <= 0 {
		page = 1
	}
	if pageSize <= 0 {
		pageSize = 20
	}
	totalPages := int((total + int64(pageSize) - 1) / int64(pageSize))

	return &response.PageResponse{
		Items:      items,
		TotalItems: total,
		Page:       page,
		PageSize:   pageSize,
		TotalPages: totalPages,
	}, nil
}

func (s *canvasServiceImpl) BatchUpdateMetadata(ctx context.Context, ownerID string, items []dto.BatchCanvasMetadataItem) (int64, error) {
	m := make(map[string]string, len(items))
	for _, it := range items {
		m[it.ID] = it.Metadata
	}
	return s.canvasRepo.BatchUpdateMetadata(ctx, ownerID, m)
}

func (s *canvasServiceImpl) BatchDeleteCanvases(ctx context.Context, ownerID string, ids []string) (int64, error) {
	return s.canvasRepo.BatchDelete(ctx, ownerID, ids)
}

func (s *canvasServiceImpl) GetSnapshotBinary(ctx context.Context, id string) ([]byte, error) {
	canvas, err := s.canvasRepo.FindByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if canvas == nil {
		return nil, ErrCanvasNotFound
	}
	return canvas.YjsStateVector, nil
}

func (s *canvasServiceImpl) SaveSnapshotBinary(ctx context.Context, id string, updateBlob []byte, _ string) error {
	canvas, err := s.canvasRepo.FindByID(ctx, id)
	if err != nil {
		return err
	}
	if canvas == nil {
		return ErrCanvasNotFound
	}
	return s.canvasRepo.UpdateCanvasFields(ctx, canvas.ID, map[string]interface{}{
		"yjs_state_vector": updateBlob,
		"updated_at":       time.Now(),
	})
}

func (s *canvasServiceImpl) GetStateVectorBinary(ctx context.Context, id string) ([]byte, error) {
	canvas, err := s.canvasRepo.FindByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if canvas == nil {
		return nil, ErrCanvasNotFound
	}
	return canvas.YjsStateVector, nil
}
