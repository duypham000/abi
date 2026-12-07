package delivery

import (
	"errors"
	"strings"

	"tomo-backend/internal/infrastructure/response"
	"tomo-backend/internal/infrastructure/security"
	"tomo-backend/internal/modules/auth/dto"
	"tomo-backend/internal/modules/auth/service"

	"github.com/gin-gonic/gin"
)

type AuthHandler struct {
	authService service.AuthService
}

func NewAuthHandler(authService service.AuthService) *AuthHandler {
	return &AuthHandler{authService: authService}
}

func (h *AuthHandler) Register(c *gin.Context) {
	var req dto.RegisterRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "Invalid request body", err)
		return
	}

	res, err := h.authService.Register(c.Request.Context(), req)
	if err != nil {
		if err == service.ErrUserExists {
			response.BadRequest(c, err.Error(), err)
			return
		}
		response.InternalServerError(c, "Failed to register user", err)
		return
	}

	response.Created(c, "User registered successfully", res)
}

func (h *AuthHandler) Login(c *gin.Context) {
	var req dto.LoginRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "Invalid login credentials request", err)
		return
	}
	if req.Email == "" && req.Identifier != "" {
		req.Email = req.Identifier
	}

	res, err := h.authService.Login(c.Request.Context(), req)
	if err != nil {
		if err == service.ErrInvalidCredentials || err == service.ErrUserDisabled {
			response.Unauthorized(c, err.Error())
			return
		}
		response.InternalServerError(c, "Login failed", err)
		return
	}

	response.OK(c, "Login successful", res)
}

func (h *AuthHandler) RefreshToken(c *gin.Context) {
	var req dto.RefreshTokenRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "Invalid refresh token request", err)
		return
	}
	if req.RefreshToken == "" && req.RefreshTokenCamel != "" {
		req.RefreshToken = req.RefreshTokenCamel
	}

	res, err := h.authService.RefreshToken(c.Request.Context(), req)
	if err != nil {
		response.Unauthorized(c, "Invalid or expired refresh token")
		return
	}

	response.OK(c, "Token refreshed successfully", res)
}

func (h *AuthHandler) Logout(c *gin.Context) {
	var req dto.RefreshTokenRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "Refresh token is required to logout", err)
		return
	}
	if req.RefreshToken == "" && req.RefreshTokenCamel != "" {
		req.RefreshToken = req.RefreshTokenCamel
	}

	_ = h.authService.Logout(c.Request.Context(), req.RefreshToken)
	response.OK(c, "Logout successful", nil)
}

func (h *AuthHandler) GetMe(c *gin.Context) {
	userIDVal, exists := c.Get(security.CtxUserID)
	if !exists {
		response.Unauthorized(c, "User unauthorized")
		return
	}

	userID := userIDVal.(string)
	profile, err := h.authService.GetProfile(c.Request.Context(), userID)
	if err != nil {
		response.NotFound(c, "User profile not found")
		return
	}

	response.OK(c, "User profile retrieved", profile)
}

func (h *AuthHandler) CreateAPIKey(c *gin.Context) {
	var req dto.CreateAPIKeyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "Invalid API key request", err)
		return
	}

	adminUserIDVal, _ := c.Get(security.CtxUserID)
	adminUserID, _ := adminUserIDVal.(string)

	created, err := h.authService.CreateAPIKey(c.Request.Context(), adminUserID, req)
	if err != nil {
		if errors.Is(err, service.ErrAPIKeyLimitReached) {
			response.BadRequest(c, err.Error(), err)
			return
		}
		response.InternalServerError(c, "Failed to create API key", err)
		return
	}

	response.Created(c, "API key created successfully", created)
}

func (h *AuthHandler) ListAPIKeys(c *gin.Context) {
	keys, err := h.authService.ListAPIKeys(c.Request.Context())
	if err != nil {
		response.InternalServerError(c, "Failed to list API keys", err)
		return
	}

	response.OK(c, "API keys retrieved", keys)
}

func (h *AuthHandler) RevokeAPIKey(c *gin.Context) {
	id := strings.TrimSpace(c.Param("id"))
	if id == "" {
		response.BadRequest(c, "Missing API key id", nil)
		return
	}

	if err := h.authService.RevokeAPIKey(c.Request.Context(), id); err != nil {
		if errors.Is(err, service.ErrAPIKeyNotFound) {
			response.NotFound(c, "API key not found")
			return
		}
		response.InternalServerError(c, "Failed to revoke API key", err)
		return
	}

	response.OK(c, "API key revoked", gin.H{"id": id, "revoked": true})
}

func (h *AuthHandler) DeleteAPIKey(c *gin.Context) {
	id := strings.TrimSpace(c.Param("id"))
	if id == "" {
		response.BadRequest(c, "Missing API key id", nil)
		return
	}

	if err := h.authService.DeleteAPIKey(c.Request.Context(), id); err != nil {
		if errors.Is(err, service.ErrAPIKeyNotFound) {
			response.NotFound(c, "API key not found")
			return
		}
		response.InternalServerError(c, "Failed to delete API key", err)
		return
	}

	response.OK(c, "API key deleted", gin.H{"id": id, "deleted": true})
}

func (h *AuthHandler) UpdateAPIKey(c *gin.Context) {
	id := strings.TrimSpace(c.Param("id"))
	if id == "" {
		response.BadRequest(c, "Missing API key id", nil)
		return
	}
	var req dto.UpdateAPIKeyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "Invalid update API key request", err)
		return
	}

	updated, err := h.authService.UpdateAPIKey(c.Request.Context(), id, req)
	if err != nil {
		if errors.Is(err, service.ErrAPIKeyNotFound) {
			response.NotFound(c, "API key not found")
			return
		}
		response.BadRequest(c, err.Error(), err)
		return
	}

	response.OK(c, "API key updated", updated)
}

func (h *AuthHandler) RotateAPIKey(c *gin.Context) {
	id := strings.TrimSpace(c.Param("id"))
	if id == "" {
		response.BadRequest(c, "Missing API key id", nil)
		return
	}

	rotated, err := h.authService.RotateAPIKey(c.Request.Context(), id)
	if err != nil {
		if errors.Is(err, service.ErrAPIKeyNotFound) {
			response.NotFound(c, "API key not found")
			return
		}
		response.InternalServerError(c, "Failed to rotate API key", err)
		return
	}

	response.OK(c, "API key rotated", rotated)
}

func (h *AuthHandler) GetAPIKeyConfig(c *gin.Context) {
	scheme := "http"
	if c.Request.TLS != nil || strings.EqualFold(c.GetHeader("X-Forwarded-Proto"), "https") {
		scheme = "https"
	}
	reqBase := ""
	if host := strings.TrimSpace(c.Request.Host); host != "" {
		prefix := "/api/v1"
		if strings.HasPrefix(c.Request.URL.Path, "/go/api/v1") {
			prefix = "/go/api/v1"
		}
		reqBase = scheme + "://" + host + prefix
	}
	cfg := h.authService.GetAPIKeyConfig(reqBase)
	response.OK(c, "API key configuration retrieved", cfg)
}

func (h *AuthHandler) VerifyAPIKey(c *gin.Context) {
	var rawKey string
	if c.Request.Method == "POST" && c.Request.ContentLength > 0 {
		var req dto.VerifyAPIKeyRequest
		if err := c.ShouldBindJSON(&req); err == nil {
			rawKey = strings.TrimSpace(req.APIKey)
			if rawKey == "" {
				rawKey = strings.TrimSpace(req.Key)
			}
		}
	}
	if rawKey == "" {
		rawKey = strings.TrimSpace(c.GetHeader(security.ApiKeyHeader))
	}
	if rawKey == "" {
		rawKey = strings.TrimSpace(c.GetHeader(security.AgentApiKeyHeader))
	}
	if rawKey == "" {
		authHeader := strings.TrimSpace(c.GetHeader(security.AuthorizationHeader))
		if len(authHeader) >= len(security.ApiKeyAuthPrefix) && strings.EqualFold(authHeader[:len(security.ApiKeyAuthPrefix)], security.ApiKeyAuthPrefix) {
			rawKey = strings.TrimSpace(authHeader[len(security.ApiKeyAuthPrefix):])
		} else if len(authHeader) >= len(security.BearerPrefix) && strings.EqualFold(authHeader[:len(security.BearerPrefix)], security.BearerPrefix) {
			rawKey = strings.TrimSpace(authHeader[len(security.BearerPrefix):])
		}
	}
	if rawKey == "" {
		rawKey = strings.TrimSpace(c.Query("api_key"))
	}
	if rawKey == "" {
		rawKey = strings.TrimSpace(c.Query("token"))
	}
	if rawKey == "" {
		response.Unauthorized(c, "API key is missing")
		return
	}

	claims, err := h.authService.ValidateAPIKey(c.Request.Context(), rawKey)
	if err != nil {
		response.Unauthorized(c, "Invalid or expired API key")
		return
	}

	response.OK(c, "API key is valid", dto.VerifyAPIKeyResponse{
		Valid:     true,
		KeyID:     claims.KeyID,
		Name:      claims.Name,
		KeyPrefix: claims.KeyPrefix,
		UserID:    claims.UserID,
		Email:     claims.Email,
		Role:      claims.Role,
		Scopes:    claims.Scopes,
		ExpiresAt: claims.ExpiresAt,
	})
}
