package service

import (
	"context"
	"errors"
	"strings"
	"time"

	"tomo-backend/internal/infrastructure/security"
	"tomo-backend/internal/modules/auth/domain"
	"tomo-backend/internal/modules/auth/dto"
	"tomo-backend/internal/modules/auth/repository"

	"github.com/google/uuid"
)

var (
	ErrUserExists         = errors.New("user with this email already exists")
	ErrInvalidCredentials = errors.New("invalid email or password")
	ErrUserDisabled       = errors.New("user account is disabled")
	ErrInvalidToken       = errors.New("invalid or expired refresh token")
	ErrInvalidAPIKey      = errors.New("invalid or expired api key")
	ErrAPIKeyNotFound     = errors.New("api key not found")
	ErrAPIKeyLimitReached = errors.New("maximum number of api keys reached")
)

type APIKeySettings struct {
	BootstrapKey      string
	DefaultTTLDays    int
	MaxKeys           int
	EnforceScopes     bool
	PublicGoBaseURL   string
	PublicNodeBaseURL string
	NodeWsURL         string
}

type AuthService interface {
	Register(ctx context.Context, req dto.RegisterRequest) (*dto.TokenResponse, error)
	Login(ctx context.Context, req dto.LoginRequest) (*dto.TokenResponse, error)
	RefreshToken(ctx context.Context, req dto.RefreshTokenRequest) (*dto.TokenResponse, error)
	Logout(ctx context.Context, refreshTokenStr string) error
	GetProfile(ctx context.Context, userID string) (*dto.UserDto, error)

	// Admin-managed API keys
	CreateAPIKey(ctx context.Context, adminUserID string, req dto.CreateAPIKeyRequest) (*dto.APIKeyDto, error)
	ListAPIKeys(ctx context.Context) ([]dto.APIKeyDto, error)
	UpdateAPIKey(ctx context.Context, id string, req dto.UpdateAPIKeyRequest) (*dto.APIKeyDto, error)
	RotateAPIKey(ctx context.Context, id string) (*dto.APIKeyDto, error)
	RevokeAPIKey(ctx context.Context, id string) error
	DeleteAPIKey(ctx context.Context, id string) error
	ValidateAPIKey(ctx context.Context, rawKey string) (*security.APIKeyClaims, error)
	EnsureBootstrapAPIKey(ctx context.Context, rawKey string) error
	GetAPIKeyConfig(requestBaseURL string) dto.APIKeyConfigDto
}

type authServiceImpl struct {
	userRepo   repository.UserRepository
	jwtManager *security.JWTManager
	settings   APIKeySettings
}

func NewAuthService(userRepo repository.UserRepository, jwtManager *security.JWTManager) AuthService {
	return NewAuthServiceWithSettings(userRepo, jwtManager, APIKeySettings{
		MaxKeys: 100,
	})
}

func NewAuthServiceWithSettings(userRepo repository.UserRepository, jwtManager *security.JWTManager, settings APIKeySettings) AuthService {
	if settings.MaxKeys == 0 {
		settings.MaxKeys = 100
	}
	return &authServiceImpl{
		userRepo:   userRepo,
		jwtManager: jwtManager,
		settings:   settings,
	}
}

func (s *authServiceImpl) Register(ctx context.Context, req dto.RegisterRequest) (*dto.TokenResponse, error) {
	existing, err := s.userRepo.FindByEmail(ctx, req.Email)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return nil, ErrUserExists
	}

	hashedPassword, err := security.HashPassword(req.Password)
	if err != nil {
		return nil, err
	}

	role := req.Role
	if role == "" {
		role = domain.RoleUser
	}

	username := strings.TrimSpace(req.Username)
	if username == "" {
		if idx := strings.Index(req.Email, "@"); idx > 0 {
			username = req.Email[:idx]
		} else {
			username = req.Email
		}
		if existingByName, err := s.userRepo.FindByIdentifier(ctx, username); err == nil && existingByName != nil {
			username = username + "-" + uuid.New().String()[:8]
		}
	} else {
		existingByName, err := s.userRepo.FindByIdentifier(ctx, username)
		if err != nil {
			return nil, err
		}
		if existingByName != nil {
			return nil, ErrUserExists
		}
	}

	user := &domain.User{
		ID:           uuid.New().String(),
		Username:     username,
		Email:        req.Email,
		PasswordHash: hashedPassword,
		FullName:     req.FullName,
		Role:         role,
		Enabled:      true,
	}

	if err := s.userRepo.CreateUser(ctx, user); err != nil {
		return nil, err
	}

	return s.generateTokenPair(ctx, user)
}

func (s *authServiceImpl) Login(ctx context.Context, req dto.LoginRequest) (*dto.TokenResponse, error) {
	identifier := req.GetIdentifier()
	if identifier == "" {
		return nil, ErrInvalidCredentials
	}

	user, err := s.userRepo.FindByIdentifier(ctx, identifier)
	if err != nil {
		return nil, err
	}
	if user == nil {
		return nil, ErrInvalidCredentials
	}

	if !user.Enabled {
		return nil, ErrUserDisabled
	}

	if !security.CheckPassword(req.Password, user.PasswordHash) {
		return nil, ErrInvalidCredentials
	}

	return s.generateTokenPair(ctx, user)
}

func (s *authServiceImpl) RefreshToken(ctx context.Context, req dto.RefreshTokenRequest) (*dto.TokenResponse, error) {
	token, err := s.userRepo.FindRefreshToken(ctx, req.RefreshToken)
	if err != nil || token == nil {
		return nil, ErrInvalidToken
	}

	user, err := s.userRepo.FindByID(ctx, token.UserID)
	if err != nil || user == nil || !user.Enabled {
		return nil, ErrInvalidToken
	}

	// Revoke old token for security (Token Rotation)
	_ = s.userRepo.RevokeRefreshToken(ctx, req.RefreshToken)

	return s.generateTokenPair(ctx, user)
}

func (s *authServiceImpl) Logout(ctx context.Context, refreshTokenStr string) error {
	return s.userRepo.RevokeRefreshToken(ctx, refreshTokenStr)
}

func (s *authServiceImpl) GetProfile(ctx context.Context, userID string) (*dto.UserDto, error) {
	user, err := s.userRepo.FindByID(ctx, userID)
	if err != nil || user == nil {
		return nil, errors.New("user not found")
	}
	userDto := dto.ToUserDto(user)
	return &userDto, nil
}

func (s *authServiceImpl) generateTokenPair(ctx context.Context, user *domain.User) (*dto.TokenResponse, error) {
	accessToken, expiresAt, err := s.jwtManager.GenerateAccessToken(user.ID, user.Email, string(user.Role))
	if err != nil {
		return nil, err
	}

	refreshTokenStr, refreshExpiresAt := s.jwtManager.GenerateRefreshToken()

	refreshToken := &domain.RefreshToken{
		ID:        uuid.New().String(),
		UserID:    user.ID,
		Token:     refreshTokenStr,
		ExpiresAt: refreshExpiresAt,
		Revoked:   false,
	}

	if err := s.userRepo.SaveRefreshToken(ctx, refreshToken); err != nil {
		return nil, err
	}

	return &dto.TokenResponse{
		AccessToken:       accessToken,
		AccessTokenCamel:  accessToken,
		RefreshToken:      refreshTokenStr,
		RefreshTokenCamel: refreshTokenStr,
		TokenType:         "Bearer",
		ExpiresAt:         expiresAt,
		ExpiresIn:         7200,
		User:              dto.ToUserDto(user),
	}, nil
}

func (s *authServiceImpl) CreateAPIKey(ctx context.Context, adminUserID string, req dto.CreateAPIKeyRequest) (*dto.APIKeyDto, error) {
	name := strings.TrimSpace(req.Name)
	if name == "" {
		return nil, errors.New("api key name is required")
	}

	targetUserID := strings.TrimSpace(req.UserID)
	if targetUserID == "" {
		targetUserID = strings.TrimSpace(adminUserID)
	}
	if targetUserID == "" {
		targetUserID = "00000000-0000-0000-0000-000000000001"
	}

	role := req.Role
	if role == "" {
		role = domain.RoleAdmin
	}

	scopes := strings.TrimSpace(req.Scopes)
	if scopes == "" {
		scopes = "mcp,api"
	}

	var rawKey, keyPrefix, keyHash string
	var err error
	if trimmedRaw := strings.TrimSpace(req.RawKey); trimmedRaw != "" {
		rawKey = trimmedRaw
		if len(rawKey) > 16 {
			keyPrefix = rawKey[:16]
		} else {
			keyPrefix = rawKey
		}
		keyHash = security.HashAPIKey(rawKey)
	} else {
		rawKey, keyPrefix, keyHash, err = security.GenerateRawAPIKey()
		if err != nil {
			return nil, err
		}
	}

	if s.settings.MaxKeys > 0 {
		count, countErr := s.userRepo.CountAPIKeys(ctx)
		if countErr != nil {
			return nil, countErr
		}
		if int(count) >= s.settings.MaxKeys {
			return nil, ErrAPIKeyLimitReached
		}
	}

	var expiresAt *time.Time
	ttlDays := req.ExpiresInDays
	if ttlDays == 0 && s.settings.DefaultTTLDays > 0 {
		ttlDays = s.settings.DefaultTTLDays
	}
	if ttlDays > 0 {
		t := time.Now().UTC().Add(time.Duration(ttlDays) * 24 * time.Hour)
		expiresAt = &t
	}

	entity := &domain.APIKey{
		ID:        uuid.New().String(),
		Name:      name,
		KeyPrefix: keyPrefix,
		KeyHash:   keyHash,
		UserID:    targetUserID,
		Role:      role,
		Scopes:    scopes,
		Revoked:   false,
		ExpiresAt: expiresAt,
		CreatedBy: adminUserID,
	}

	if err := s.userRepo.CreateAPIKey(ctx, entity); err != nil {
		return nil, err
	}

	out := dto.ToAPIKeyDto(entity, rawKey)
	return &out, nil
}

func (s *authServiceImpl) ListAPIKeys(ctx context.Context) ([]dto.APIKeyDto, error) {
	keys, err := s.userRepo.ListAPIKeys(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]dto.APIKeyDto, 0, len(keys))
	for i := range keys {
		out = append(out, dto.ToAPIKeyDto(&keys[i], ""))
	}
	return out, nil
}

func (s *authServiceImpl) UpdateAPIKey(ctx context.Context, id string, req dto.UpdateAPIKeyRequest) (*dto.APIKeyDto, error) {
	existing, err := s.userRepo.FindAPIKeyByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if existing == nil {
		return nil, ErrAPIKeyNotFound
	}

	if req.Name != nil {
		trimmed := strings.TrimSpace(*req.Name)
		if trimmed == "" {
			return nil, errors.New("api key name cannot be empty")
		}
		existing.Name = trimmed
	}
	if req.Role != nil && *req.Role != "" {
		existing.Role = *req.Role
	}
	if req.Scopes != nil {
		trimmed := strings.TrimSpace(*req.Scopes)
		if trimmed == "" {
			trimmed = "mcp,api"
		}
		existing.Scopes = trimmed
	}
	if req.Revoked != nil {
		existing.Revoked = *req.Revoked
	}
	if req.ClearExpiry {
		existing.ExpiresAt = nil
	} else if req.ExpiresInDays != nil {
		if *req.ExpiresInDays <= 0 {
			existing.ExpiresAt = nil
		} else {
			t := time.Now().UTC().Add(time.Duration(*req.ExpiresInDays) * 24 * time.Hour)
			existing.ExpiresAt = &t
		}
	}

	if err := s.userRepo.UpdateAPIKey(ctx, existing); err != nil {
		return nil, err
	}
	out := dto.ToAPIKeyDto(existing, "")
	return &out, nil
}

func (s *authServiceImpl) RotateAPIKey(ctx context.Context, id string) (*dto.APIKeyDto, error) {
	existing, err := s.userRepo.FindAPIKeyByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if existing == nil {
		return nil, ErrAPIKeyNotFound
	}

	rawKey, keyPrefix, keyHash, err := security.GenerateRawAPIKey()
	if err != nil {
		return nil, err
	}
	existing.KeyPrefix = keyPrefix
	existing.KeyHash = keyHash
	existing.Revoked = false

	if err := s.userRepo.UpdateAPIKey(ctx, existing); err != nil {
		return nil, err
	}
	out := dto.ToAPIKeyDto(existing, rawKey)
	return &out, nil
}

func (s *authServiceImpl) RevokeAPIKey(ctx context.Context, id string) error {
	existing, err := s.userRepo.FindAPIKeyByID(ctx, id)
	if err != nil {
		return err
	}
	if existing == nil {
		return ErrAPIKeyNotFound
	}
	return s.userRepo.RevokeAPIKey(ctx, id)
}

func (s *authServiceImpl) DeleteAPIKey(ctx context.Context, id string) error {
	existing, err := s.userRepo.FindAPIKeyByID(ctx, id)
	if err != nil {
		return err
	}
	if existing == nil {
		return ErrAPIKeyNotFound
	}
	return s.userRepo.DeleteAPIKey(ctx, id)
}

func (s *authServiceImpl) ValidateAPIKey(ctx context.Context, rawKey string) (*security.APIKeyClaims, error) {
	trimmed := strings.TrimSpace(rawKey)
	if trimmed == "" {
		return nil, ErrInvalidAPIKey
	}

	keyHash := security.HashAPIKey(trimmed)
	key, err := s.userRepo.FindAPIKeyByHash(ctx, keyHash)
	if err != nil || key == nil {
		return nil, ErrInvalidAPIKey
	}
	if key.Revoked {
		return nil, ErrInvalidAPIKey
	}
	if key.ExpiresAt != nil && !key.ExpiresAt.After(time.Now()) {
		return nil, ErrInvalidAPIKey
	}

	userID := key.UserID
	email := "apikey@tomo.app"
	role := key.Role
	if user, uErr := s.userRepo.FindByID(ctx, key.UserID); uErr == nil && user != nil {
		if !user.Enabled {
			return nil, ErrUserDisabled
		}
		if user.Email != "" {
			email = user.Email
		}
		if role == "" {
			role = user.Role
		}
	}
	if role == "" {
		role = domain.RoleAdmin
	}

	_ = s.userRepo.TouchAPIKeyLastUsed(ctx, key.ID, time.Now().UTC())

	return &security.APIKeyClaims{
		KeyID:     key.ID,
		Name:      key.Name,
		KeyPrefix: key.KeyPrefix,
		UserID:    userID,
		Email:     email,
		Role:      string(role),
		Scopes:    security.ParseScopes(key.Scopes),
		ExpiresAt: key.ExpiresAt,
	}, nil
}

func (s *authServiceImpl) GetAPIKeyConfig(requestBaseURL string) dto.APIKeyConfigDto {
	goAPIBase := strings.TrimRight(strings.TrimSpace(s.settings.PublicGoBaseURL), "/")
	if goAPIBase == "" {
		goAPIBase = strings.TrimRight(strings.TrimSpace(requestBaseURL), "/")
	}
	if goAPIBase == "" {
		goAPIBase = "http://127.0.0.1:8080/api/v1"
	}

	goRoot := strings.TrimSuffix(goAPIBase, "/api/v1")
	goRoot = strings.TrimSuffix(goRoot, "/go/v1")
	goRoot = strings.TrimSuffix(goRoot, "/v1")
	goMCPURL := strings.TrimRight(goRoot, "/") + "/mcp"

	nodeAPIBase := strings.TrimRight(strings.TrimSpace(s.settings.PublicNodeBaseURL), "/")
	if nodeAPIBase == "" {
		nodeAPIBase = "http://127.0.0.1:8006/api/v1"
	}
	nodeMCPURL := strings.TrimRight(nodeAPIBase, "/") + "/mcp"

	nodeWSURL := strings.TrimRight(strings.TrimSpace(s.settings.NodeWsURL), "/")
	if nodeWSURL == "" {
		nodeWSURL = "ws://127.0.0.1:1234/ws/yjs"
	}

	return dto.APIKeyConfigDto{
		Prefix:              security.ApiKeyPrefix,
		AcceptedHeaders:     []string{security.ApiKeyHeader, security.AgentApiKeyHeader, "Authorization: Bearer <key>", "Authorization: ApiKey <key>"},
		AcceptedQueryParams: []string{"api_key", "token"},
		AvailableScopes: []dto.APIKeyScopeOption{
			{Key: "mcp", Label: "MCP", Description: "Access MCP Streamable HTTP & Stdio tools"},
			{Key: "api", Label: "Full API", Description: "Broad access across Go REST endpoints"},
			{Key: "docs:read", Label: "Docs Read", Description: "Read documents, tree, and revisions"},
			{Key: "docs:write", Label: "Docs Write", Description: "Create and update documents"},
			{Key: "canvas:read", Label: "Canvas Read", Description: "Read whiteboards and scenes"},
			{Key: "canvas:write", Label: "Canvas Write", Description: "Create and update whiteboards"},
			{Key: "agent", Label: "Agent", Description: "Invoke GemOps agent endpoints"},
			{Key: "translate", Label: "Translate", Description: "Access Node translation API when guarded"},
			{Key: "yjs", Label: "Yjs Sync", Description: "Connect to Yjs collaboration WebSocket"},
		},
		DefaultScopes:          "mcp,api",
		AvailableRoles:         []string{string(domain.RoleAdmin), string(domain.RoleEditor), string(domain.RoleUser)},
		DefaultTTLDays:         s.settings.DefaultTTLDays,
		MaxKeys:                s.settings.MaxKeys,
		EnforceScopes:          s.settings.EnforceScopes,
		BootstrapKeyConfigured: strings.TrimSpace(s.settings.BootstrapKey) != "",
		Endpoints: dto.APIKeyEndpointsInfo{
			GoAPIBase:   goAPIBase,
			GoMCPURL:    goMCPURL,
			NodeAPIBase: nodeAPIBase,
			NodeMCPURL:  nodeMCPURL,
			NodeWSURL:   nodeWSURL,
			VerifyURL:   goAPIBase + "/auth/api-keys/verify",
		},
		EnvVars: []dto.APIKeyEnvVarInfo{
			{Name: "TOMO_ADMIN_API_KEY", Service: "go", DefaultValue: "", Description: "Bootstrap deterministic admin API key on startup (fallback: TOMO_API_KEY)"},
			{Name: "API_KEY_DEFAULT_TTL_DAYS", Service: "go", DefaultValue: "0", Description: "Default expiration in days when creating keys without expires_in_days (0 = never)"},
			{Name: "API_KEY_MAX_COUNT", Service: "go", DefaultValue: "100", Description: "Maximum total API keys allowed in database (0 = unlimited)"},
			{Name: "API_KEY_ENFORCE_SCOPES", Service: "go", DefaultValue: "false", Description: "Enforce per-route scope checks on API-key-authenticated requests"},
			{Name: "TOMO_API_KEY", Service: "node", DefaultValue: "", Description: "Default API key for Node MCP stdio/HTTP fallback"},
			{Name: "NODE_API_KEY_VERIFY", Service: "node", DefaultValue: "true", Description: "Verify incoming API keys upfront on Node /mcp via Go /auth/api-keys/verify"},
			{Name: "NODE_TRANSLATE_REQUIRE_API_KEY", Service: "node", DefaultValue: "false", Description: "Require valid API key (scope: translate) on Node /translate"},
			{Name: "NODE_API_KEY_CACHE_TTL_MS", Service: "node", DefaultValue: "30000", Description: "SHA-256 verification cache TTL in milliseconds"},
		},
	}
}

func (s *authServiceImpl) EnsureBootstrapAPIKey(ctx context.Context, rawKey string) error {
	trimmed := strings.TrimSpace(rawKey)
	if trimmed == "" {
		return nil
	}
	keyHash := security.HashAPIKey(trimmed)
	existing, err := s.userRepo.FindAPIKeyByHash(ctx, keyHash)
	if err != nil {
		return err
	}
	if existing != nil {
		return nil
	}

	keyPrefix := trimmed
	if len(keyPrefix) > 16 {
		keyPrefix = keyPrefix[:16]
	}

	adminID := "00000000-0000-0000-0000-000000000001"
	entity := &domain.APIKey{
		ID:        uuid.New().String(),
		Name:      "Bootstrap Admin API Key",
		KeyPrefix: keyPrefix,
		KeyHash:   keyHash,
		UserID:    adminID,
		Role:      domain.RoleAdmin,
		Scopes:    "mcp,api",
		Revoked:   false,
		CreatedBy: adminID,
	}
	return s.userRepo.CreateAPIKey(ctx, entity)
}
