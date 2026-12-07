package security

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
	"time"
)

const (
	ApiKeyHeader      = "X-Api-Key"
	AgentApiKeyHeader = "X-Agent-Api-Key"
	ApiKeyPrefix      = "tomo_ak_"
	CtxAuthMethod     = "auth_method"
	CtxApiKeyID       = "api_key_id"
	CtxApiKeyScopes   = "api_key_scopes"
)

type APIKeyClaims struct {
	KeyID     string
	Name      string
	KeyPrefix string
	UserID    string
	Email     string
	Role      string
	Scopes    []string
	ExpiresAt *time.Time
}

type APIKeyValidator interface {
	ValidateAPIKey(ctx context.Context, rawKey string) (*APIKeyClaims, error)
}

// GenerateRawAPIKey creates a new random API key with prefix "tomo_ak_",
// returning the plaintext key, its display prefix, and its SHA-256 hex digest.
func GenerateRawAPIKey() (rawKey string, keyPrefix string, keyHash string, err error) {
	buf := make([]byte, 24)
	if _, err = rand.Read(buf); err != nil {
		return "", "", "", fmt.Errorf("generate random api key: %w", err)
	}
	rawKey = ApiKeyPrefix + hex.EncodeToString(buf)
	keyPrefix = rawKey[:16]
	keyHash = HashAPIKey(rawKey)
	return rawKey, keyPrefix, keyHash, nil
}

// HashAPIKey computes the lowercase hex SHA-256 hash of a raw API key.
func HashAPIKey(rawKey string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(rawKey)))
	return hex.EncodeToString(sum[:])
}

// IsAPIKeyFormat reports whether token uses the Tomo API key prefix.
func IsAPIKeyFormat(token string) bool {
	return strings.HasPrefix(strings.TrimSpace(token), ApiKeyPrefix)
}

// ParseScopes splits a comma-separated scope string into deduplicated lowercase scopes.
func ParseScopes(raw string) []string {
	parts := strings.Split(raw, ",")
	seen := make(map[string]struct{}, len(parts))
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		s := strings.ToLower(strings.TrimSpace(p))
		if s == "" {
			continue
		}
		if _, ok := seen[s]; ok {
			continue
		}
		seen[s] = struct{}{}
		out = append(out, s)
	}
	return out
}

// HasAnyScope checks whether granted scopes satisfy any of the required scopes.
// Wildcard "*" and broad "api" grant access to all API-scoped operations.
func HasAnyScope(granted []string, required ...string) bool {
	if len(required) == 0 {
		return true
	}
	reqSet := make(map[string]struct{}, len(required))
	for _, r := range required {
		s := strings.ToLower(strings.TrimSpace(r))
		if s != "" {
			reqSet[s] = struct{}{}
		}
	}
	if len(reqSet) == 0 {
		return true
	}
	for _, g := range granted {
		s := strings.ToLower(strings.TrimSpace(g))
		if s == "*" || s == "api" {
			return true
		}
		if _, ok := reqSet[s]; ok {
			return true
		}
	}
	return false
}
