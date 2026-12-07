import dotenv from 'dotenv';

dotenv.config();

function num(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

function normalizeApiBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (
    trimmed.endsWith('/api/v1') ||
    trimmed.endsWith('/go/v1') ||
    trimmed.endsWith('/go/api/v1')
  ) {
    return trimmed;
  }
  return `${trimmed}/api/v1`;
}

function normalizeWsUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/ws/yjs')) {
    return trimmed;
  }
  return `${trimmed}/ws/yjs`;
}

/**
 * Config for the `api` role (translate HTTP service). The `server`/`worker`
 * (yjs) roles read their own env inline at module init — see src/roles/*.js.
 */
export const config = {
  port: num(process.env.PORT, 8006),
  cacheTtlSeconds: num(process.env.CACHE_TTL_SECONDS, 259200), // 3 days
  rateLimit: {
    windowMs: num(process.env.RATE_LIMIT_WINDOW_MS, 60_000),
    max: num(process.env.RATE_LIMIT_MAX, 15),
  },
  corsOrigin: process.env.CORS_ORIGIN || '*',
  defaultSourceLang: process.env.DEFAULT_SOURCE_LANG || 'en',
  defaultTargetLang: process.env.DEFAULT_TARGET_LANG || 'vi',
  googleEndpoint: 'https://translate.googleapis.com/translate_a/single',
  googleTimeoutMs: 8000,
  apiKey: {
    defaultApiKey: (process.env.TOMO_API_KEY || '').trim(),
    goApiBase: normalizeApiBase(
      process.env.TOMO_API_BASE ||
        process.env.YJS_JAVA_BASE_URL ||
        process.env.VITE_GO_API_URL ||
        'http://127.0.0.1:8080/api/v1',
    ),
    wsUrl: normalizeWsUrl(
      process.env.TOMO_WS_URL ||
        process.env.NODE_WS_URL ||
        process.env.VITE_NODE_WS_URL ||
        'ws://127.0.0.1:1234/ws/yjs',
    ),
    verifyEnabled: bool(process.env.NODE_API_KEY_VERIFY, true),
    translateRequireApiKey: bool(process.env.NODE_TRANSLATE_REQUIRE_API_KEY, false),
    cacheTtlMs: num(process.env.NODE_API_KEY_CACHE_TTL_MS, 30_000),
    verifyTimeoutMs: num(process.env.NODE_API_KEY_VERIFY_TIMEOUT_MS, 3_000),
  },
} as const;
