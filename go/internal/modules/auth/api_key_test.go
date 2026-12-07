package auth_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"tomo-backend/internal/infrastructure/security"
	"tomo-backend/internal/modules/auth"
	"tomo-backend/internal/modules/auth/domain"
	"tomo-backend/internal/modules/auth/service"

	"github.com/gin-gonic/gin"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func setupAuthTestRouter(t *testing.T, settings service.APIKeySettings) (*gin.Engine, *security.JWTManager, *auth.Module) {
	t.Helper()
	gin.SetMode(gin.TestMode)

	db, err := gorm.Open(sqlite.Open("file:"+t.Name()+"?mode=memory&cache=shared"), &gorm.Config{})
	if err != nil {
		t.Fatalf("failed to open sqlite: %v", err)
	}

	jwtMgr := security.NewJWTManager("test-secret-key", time.Hour, 24*time.Hour)
	mod := auth.InitModuleWithConfig(db, jwtMgr, settings)

	r := gin.New()
	v1 := r.Group("/api/v1")
	mod.RegisterRoutes(v1, jwtMgr)

	// Protected route with scope enforcement for testing RequireScopes
	scoped := v1.Group("/scoped-mcp")
	scoped.Use(security.AuthMiddleware(jwtMgr), security.RequireScopes(settings.EnforceScopes, "mcp"))
	scoped.GET("", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	return r, jwtMgr, mod
}

func TestAPIKeyLifecycleConfigUpdateRotateVerifyAndScopes(t *testing.T) {
	settings := service.APIKeySettings{
		BootstrapKey:      "tomo_ak_bootstrap_test_123456",
		DefaultTTLDays:    30,
		MaxKeys:           10,
		EnforceScopes:     true,
		PublicGoBaseURL:   "https://api.example.com/go/api/v1",
		PublicNodeBaseURL: "https://api.example.com/node/api/v1",
		NodeWsURL:         "wss://ws.example.com/ws/yjs",
	}
	r, jwtMgr, _ := setupAuthTestRouter(t, settings)

	adminToken, _, err := jwtMgr.GenerateAccessToken("00000000-0000-0000-0000-000000000001", "admin@tomo.app", string(domain.RoleAdmin))
	if err != nil {
		t.Fatalf("failed to mint admin token: %v", err)
	}
	userToken, _, err := jwtMgr.GenerateAccessToken("user-1", "user@tomo.app", string(domain.RoleUser))
	if err != nil {
		t.Fatalf("failed to mint user token: %v", err)
	}

	// 1. Non-admin cannot access /auth/api-keys/config
	reqCfgDenied := httptest.NewRequest(http.MethodGet, "/api/v1/auth/api-keys/config", nil)
	reqCfgDenied.Header.Set("Authorization", "Bearer "+userToken)
	wCfgDenied := httptest.NewRecorder()
	r.ServeHTTP(wCfgDenied, reqCfgDenied)
	if wCfgDenied.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin config, got %d", wCfgDenied.Code)
	}

	// 2. Admin reads /auth/api-keys/config
	reqCfg := httptest.NewRequest(http.MethodGet, "/api/v1/auth/api-keys/config", nil)
	reqCfg.Header.Set("Authorization", "Bearer "+adminToken)
	wCfg := httptest.NewRecorder()
	r.ServeHTTP(wCfg, reqCfg)
	if wCfg.Code != http.StatusOK {
		t.Fatalf("expected 200 on config, got %d (%s)", wCfg.Code, wCfg.Body.String())
	}
	if strings.Contains(wCfg.Body.String(), "tomo_ak_bootstrap_test_123456") {
		t.Fatalf("config endpoint leaked bootstrap key secret!")
	}
	var cfgEnv struct {
		Data struct {
			Prefix                 string `json:"prefix"`
			BootstrapKeyConfigured bool   `json:"bootstrap_key_configured"`
			EnforceScopes          bool   `json:"enforce_scopes"`
			DefaultTTLDays         int    `json:"default_ttl_days"`
		} `json:"data"`
	}
	if err := json.Unmarshal(wCfg.Body.Bytes(), &cfgEnv); err != nil {
		t.Fatalf("unmarshal config: %v", err)
	}
	if cfgEnv.Data.Prefix != "tomo_ak_" || !cfgEnv.Data.BootstrapKeyConfigured || !cfgEnv.Data.EnforceScopes || cfgEnv.Data.DefaultTTLDays != 30 {
		t.Fatalf("unexpected config payload: %+v", cfgEnv.Data)
	}

	// 3. Create API key with restricted scope "translate"
	createBody := bytes.NewBufferString(`{"name":"translator-key","scopes":"translate"}`)
	reqCreate := httptest.NewRequest(http.MethodPost, "/api/v1/auth/api-keys", createBody)
	reqCreate.Header.Set("Authorization", "Bearer "+adminToken)
	reqCreate.Header.Set("Content-Type", "application/json")
	wCreate := httptest.NewRecorder()
	r.ServeHTTP(wCreate, reqCreate)
	if wCreate.Code != http.StatusCreated {
		t.Fatalf("expected 201 create, got %d (%s)", wCreate.Code, wCreate.Body.String())
	}
	var createEnv struct {
		Data struct {
			ID        string     `json:"id"`
			APIKey    string     `json:"api_key"`
			ExpiresAt *time.Time `json:"expires_at"`
		} `json:"data"`
	}
	if err := json.Unmarshal(wCreate.Body.Bytes(), &createEnv); err != nil {
		t.Fatalf("unmarshal create: %v", err)
	}
	if !strings.HasPrefix(createEnv.Data.APIKey, "tomo_ak_") || createEnv.Data.ExpiresAt == nil {
		t.Fatalf("expected tomo_ak_ key with default TTL expiry, got %+v", createEnv.Data)
	}
	keyID := createEnv.Data.ID
	origKey := createEnv.Data.APIKey

	// 4. Scoped route /scoped-mcp rejects key with only "translate" scope when EnforceScopes=true
	reqScopeFail := httptest.NewRequest(http.MethodGet, "/api/v1/scoped-mcp", nil)
	reqScopeFail.Header.Set("X-Api-Key", origKey)
	wScopeFail := httptest.NewRecorder()
	r.ServeHTTP(wScopeFail, reqScopeFail)
	if wScopeFail.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for missing mcp scope, got %d", wScopeFail.Code)
	}

	// 5. Update API key to add "mcp" scope
	reqUpdate := httptest.NewRequest(http.MethodPatch, "/api/v1/auth/api-keys/"+keyID, bytes.NewBufferString(`{"name":"mcp-key","scopes":"mcp,translate","clear_expiry":true}`))
	reqUpdate.Header.Set("Authorization", "Bearer "+adminToken)
	reqUpdate.Header.Set("Content-Type", "application/json")
	wUpdate := httptest.NewRecorder()
	r.ServeHTTP(wUpdate, reqUpdate)
	if wUpdate.Code != http.StatusOK {
		t.Fatalf("expected 200 update, got %d (%s)", wUpdate.Code, wUpdate.Body.String())
	}

	// 6. Verify updated key via POST /auth/api-keys/verify (body)
	reqVerify := httptest.NewRequest(http.MethodPost, "/api/v1/auth/api-keys/verify", bytes.NewBufferString(`{"api_key":"`+origKey+`"}`))
	reqVerify.Header.Set("Content-Type", "application/json")
	wVerify := httptest.NewRecorder()
	r.ServeHTTP(wVerify, reqVerify)
	if wVerify.Code != http.StatusOK {
		t.Fatalf("expected 200 verify, got %d (%s)", wVerify.Code, wVerify.Body.String())
	}

	// 7. Scoped route now succeeds
	reqScopeOK := httptest.NewRequest(http.MethodGet, "/api/v1/scoped-mcp", nil)
	reqScopeOK.Header.Set("X-Api-Key", origKey)
	wScopeOK := httptest.NewRecorder()
	r.ServeHTTP(wScopeOK, reqScopeOK)
	if wScopeOK.Code != http.StatusOK {
		t.Fatalf("expected 200 for mcp scope, got %d", wScopeOK.Code)
	}

	// 8. Rotate API key -> old key invalid (401), new key valid (200)
	reqRotate := httptest.NewRequest(http.MethodPost, "/api/v1/auth/api-keys/"+keyID+"/rotate", nil)
	reqRotate.Header.Set("Authorization", "Bearer "+adminToken)
	wRotate := httptest.NewRecorder()
	r.ServeHTTP(wRotate, reqRotate)
	if wRotate.Code != http.StatusOK {
		t.Fatalf("expected 200 rotate, got %d (%s)", wRotate.Code, wRotate.Body.String())
	}
	var rotateEnv struct {
		Data struct {
			APIKey string `json:"api_key"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wRotate.Body.Bytes(), &rotateEnv)
	newKey := rotateEnv.Data.APIKey
	if newKey == "" || newKey == origKey {
		t.Fatalf("expected new rotated key different from original")
	}

	reqVerifyOld := httptest.NewRequest(http.MethodPost, "/api/v1/auth/api-keys/verify", nil)
	reqVerifyOld.Header.Set("X-Api-Key", origKey)
	wVerifyOld := httptest.NewRecorder()
	r.ServeHTTP(wVerifyOld, reqVerifyOld)
	if wVerifyOld.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for old rotated key, got %d", wVerifyOld.Code)
	}

	reqVerifyNew := httptest.NewRequest(http.MethodPost, "/api/v1/auth/api-keys/verify", nil)
	reqVerifyNew.Header.Set("X-Api-Key", newKey)
	wVerifyNew := httptest.NewRecorder()
	r.ServeHTTP(wVerifyNew, reqVerifyNew)
	if wVerifyNew.Code != http.StatusOK {
		t.Fatalf("expected 200 for new rotated key, got %d", wVerifyNew.Code)
	}
}
