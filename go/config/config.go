package config

import (
	"bufio"
	"log"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Environment          string
	ServerPort           string
	DBDriver             string // "sqlite" or "postgres"
	DBDsn                string
	JWTSecret            string
	JWTAccessTTL         time.Duration
	JWTRefreshTTL        time.Duration
	YjsSecret            string
	CORSAllowedOrigins   []string
	GitHubAPIBaseURL     string
	CacheTTLHours        int
	WorkspaceRoot        string
	NodeWsURL            string
	TomoAdminAPIKey      string
	APIKeyDefaultTTLDays int
	APIKeyMaxCount       int
	APIKeyEnforceScopes  bool
	PublicGoBaseURL      string
	PublicNodeBaseURL    string
	GemOpsBaseURL        string
	GemOpsSocketPath     string
	GemOpsAuthToken      string
	GemOpsBasicUser      string
	GemOpsBasicPass      string
	GemOpsDefaultHarness string
	GemOpsTurnTimeout    time.Duration
	DeepgramAPIKeys      []string
	DeepgramSTTModel     string
	DeepgramBaseURL      string
	GroqAPIKeys          []string
	GroqSTTModel         string
	GroqBaseURL          string
	STTMaxUploadMB       int
	STTCooldown          time.Duration
	STTTimeout           time.Duration
	STTRequireAuth       bool
}

func LoadConfig() *Config {
	// Attempt loading .env files in priority order
	appEnv := strings.ToLower(strings.TrimSpace(os.Getenv("APP_ENV")))
	envFile := getEnv("ENV_FILE", "")
	if envFile != "" {
		_ = loadDotEnv(envFile)
	} else if appEnv == "production" {
		_ = loadDotEnv(".env.production")
		_ = loadDotEnv(".env")
	} else {
		// Load .env.local and .env in non-production environments
		_ = loadDotEnv(".env.local")
		_ = loadDotEnv(".env")
	}

	appEnv = getEnv("APP_ENV", "development")
	if appEnv == "production" {
		_ = loadDotEnv(".env.production")
	}

	corsOriginsStr := getEnv("CORS_ALLOWED_ORIGINS", "*")
	corsOrigins := strings.Split(corsOriginsStr, ",")
	for i := range corsOrigins {
		corsOrigins[i] = strings.TrimSpace(corsOrigins[i])
	}

	nodeWsUrl := getEnv("NODE_WS_URL", getEnv("VITE_NODE_WS_URL", "ws://127.0.0.1:1234"))
	if !strings.HasSuffix(nodeWsUrl, "/ws/yjs") {
		nodeWsUrl = strings.TrimRight(nodeWsUrl, "/") + "/ws/yjs"
	}

	return &Config{
		Environment:          appEnv,
		ServerPort:           getEnv("SERVER_PORT", "8080"),
		DBDriver:             getEnv("DB_DRIVER", "sqlite"),
		DBDsn:                getEnv("DB_DSN", "tomo_dev.db"),
		JWTSecret:            getEnv("JWT_SECRET", "dev-secret-key-tomo-2026"),
		JWTAccessTTL:         time.Duration(getEnvAsInt("JWT_ACCESS_TTL_MINUTES", 60)) * time.Minute,
		JWTRefreshTTL:        time.Duration(getEnvAsInt("JWT_REFRESH_TTL_DAYS", 7)) * 24 * time.Hour,
		YjsSecret:            getEnv("YJS_SECRET", "dev-yjs-token-secret-tomo"),
		CORSAllowedOrigins:   corsOrigins,
		GitHubAPIBaseURL:     getEnv("GITHUB_API_BASE_URL", "https://api.github.com"),
		CacheTTLHours:        getEnvAsInt("CACHE_TTL_HOURS", 24),
		WorkspaceRoot:        getEnv("WORKSPACE_ROOT", "./data/workspaces"),
		NodeWsURL:            nodeWsUrl,
		TomoAdminAPIKey:      getEnv("TOMO_ADMIN_API_KEY", getEnv("TOMO_API_KEY", "")),
		APIKeyDefaultTTLDays: getEnvAsInt("API_KEY_DEFAULT_TTL_DAYS", 0),
		APIKeyMaxCount:       getEnvAsInt("API_KEY_MAX_COUNT", 100),
		APIKeyEnforceScopes:  getEnvAsBool("API_KEY_ENFORCE_SCOPES", false),
		PublicGoBaseURL:      getEnv("PUBLIC_GO_API_URL", ""),
		PublicNodeBaseURL:    getEnv("PUBLIC_NODE_API_URL", ""),
		GemOpsBaseURL:        getEnv("GEMOPS_BASE_URL", getEnv("AGENT_TCP_URL", "http://127.0.0.1:9090")),
		GemOpsSocketPath:     getEnv("GEMOPS_SOCKET_PATH", getEnv("AGENT_SOCKET_PATH", "/run/agent/agent.sock")),
		GemOpsAuthToken:      getEnv("GEMOPS_AUTH_TOKEN", getEnv("WEB_AUTH_TOKEN", "")),
		GemOpsBasicUser:      getEnv("GEMOPS_BASIC_USER", getEnv("WEB_BASIC_USER", "")),
		GemOpsBasicPass:      getEnv("GEMOPS_BASIC_PASS", getEnv("WEB_BASIC_PASS", "")),
		GemOpsDefaultHarness: getEnv("GEMOPS_DEFAULT_HARNESS", ""),
		GemOpsTurnTimeout:    time.Duration(getEnvAsInt("GEMOPS_TURN_TIMEOUT_SEC", 300)) * time.Second,
		DeepgramAPIKeys:      parseAPIKeyList("DEEPGRAM_API_KEYS", "DEEPGRAM_API_KEY"),
		DeepgramSTTModel:     getEnv("DEEPGRAM_STT_MODEL", "nova-3"),
		DeepgramBaseURL:      strings.TrimRight(getEnv("DEEPGRAM_BASE_URL", "https://api.deepgram.com"), "/"),
		GroqAPIKeys:          parseAPIKeyList("GROQ_API_KEYS", "GROQ_API_KEY"),
		GroqSTTModel:         getEnv("GROQ_STT_MODEL", "whisper-large-v3-turbo"),
		GroqBaseURL:          strings.TrimRight(getEnv("GROQ_BASE_URL", "https://api.groq.com"), "/"),
		STTMaxUploadMB:       getEnvAsInt("STT_MAX_UPLOAD_MB", 25),
		STTCooldown:          time.Duration(getEnvAsInt("STT_COOLDOWN_SEC", 60)) * time.Second,
		STTTimeout:           time.Duration(getEnvAsInt("STT_TIMEOUT_SEC", 45)) * time.Second,
		STTRequireAuth:       getEnvAsBool("STT_REQUIRE_AUTH", false),
	}
}

func findEnvFile(filename string) string {
	paths := []string{
		filename,
		"../" + filename,
		"../../" + filename,
		"../../../" + filename,
	}
	for _, p := range paths {
		if _, err := os.Stat(p); err == nil {
			return p
		}
	}
	return filename
}

func loadDotEnv(filepath string) error {
	resolvedPath := findEnvFile(filepath)
	file, err := os.Open(resolvedPath)
	if err != nil {
		return err
	}
	defer file.Close()

	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		parts := strings.SplitN(line, "=", 2)
		if len(parts) == 2 {
			key := strings.TrimSpace(parts[0])
			val := strings.TrimSpace(parts[1])
			val = stripUnquotedComment(val)
			val = strings.Trim(val, `"'`)
			if _, exists := os.LookupEnv(key); !exists {
				_ = os.Setenv(key, val)
			}
		}
	}
	log.Printf("Loaded environment settings from %s", resolvedPath)
	return nil
}

func stripUnquotedComment(val string) string {
	if len(val) >= 2 && ((val[0] == '"' && val[len(val)-1] == '"') || (val[0] == '\'' && val[len(val)-1] == '\'')) {
		return val
	}
	if idx := strings.Index(val, " #"); idx >= 0 {
		return strings.TrimSpace(val[:idx])
	}
	if idx := strings.Index(val, "\t#"); idx >= 0 {
		return strings.TrimSpace(val[:idx])
	}
	return val
}

func getEnv(key, fallback string) string {
	if val, ok := os.LookupEnv(key); ok && val != "" {
		return val
	}
	return fallback
}

func getEnvAsInt(key string, fallback int) int {
	if valStr, ok := os.LookupEnv(key); ok {
		if val, err := strconv.Atoi(valStr); err == nil {
			return val
		}
	}
	return fallback
}

func getEnvAsBool(key string, fallback bool) bool {
	if valStr, ok := os.LookupEnv(key); ok {
		switch strings.ToLower(strings.TrimSpace(valStr)) {
		case "1", "true", "yes", "on":
			return true
		case "0", "false", "no", "off":
			return false
		}
	}
	return fallback
}

func parseAPIKeyList(multiEnvKey, singleEnvKey string) []string {
	seen := make(map[string]struct{})
	var keys []string

	appendParts := func(raw string) {
		if raw == "" {
			return
		}
		fields := strings.FieldsFunc(raw, func(r rune) bool {
			return r == ',' || r == ';' || r == '\n' || r == '\r' || r == '\t' || r == ' '
		})
		for _, f := range fields {
			k := strings.TrimSpace(strings.Trim(f, `"'`))
			if k == "" {
				continue
			}
			if _, ok := seen[k]; ok {
				continue
			}
			seen[k] = struct{}{}
			keys = append(keys, k)
		}
	}

	appendParts(os.Getenv(multiEnvKey))
	appendParts(os.Getenv(singleEnvKey))
	return keys
}
