import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';

export interface ExtractedCredentials {
  apiKey: string;
  authToken: string;
}

export interface VerifiedApiKeyInfo {
  valid: boolean;
  key_id: string;
  name: string;
  key_prefix: string;
  user_id: string;
  email: string;
  role: string;
  scopes: string[];
  expires_at?: string;
}

export type ApiKeyVerifyResult =
  | { ok: true; info: VerifiedApiKeyInfo }
  | { ok: false; status: 401 | 403 | 502; message: string };

interface CacheEntry {
  info: VerifiedApiKeyInfo;
  expiresAt: number;
}

const MAX_CACHE_ENTRIES = 500;
const verifyCache = new Map<string, CacheEntry>();

function hashKey(rawKey: string): string {
  return createHash('sha256').update(rawKey.trim()).digest('hex');
}

export function clearApiKeyVerifyCache(): void {
  verifyCache.clear();
}

function firstHeaderString(val: string | string[] | undefined): string {
  if (typeof val === 'string') return val.trim();
  if (Array.isArray(val) && typeof val[0] === 'string') return val[0].trim();
  return '';
}

function isUnexpandedPlaceholder(val: string): boolean {
  return /^\$\{[^}]+\}$/.test(val.trim());
}

export function extractAuthCredentials(
  headers: Record<string, string | string[] | undefined>,
  query: Record<string, unknown>,
  fallback: { apiKey?: string; authToken?: string } = {},
): ExtractedCredentials {
  const xApiKey =
    firstHeaderString(headers['x-api-key']) ||
    firstHeaderString(headers['x-agent-api-key']) ||
    (typeof query.api_key === 'string' ? query.api_key.trim() : '');
  if (xApiKey && !isUnexpandedPlaceholder(xApiKey)) {
    return { apiKey: xApiKey, authToken: '' };
  }

  const authHeader = firstHeaderString(headers.authorization);
  if (authHeader) {
    const apiKeyMatch = authHeader.match(/^ApiKey\s+(.+)$/i);
    if (apiKeyMatch && apiKeyMatch[1].trim() && !isUnexpandedPlaceholder(apiKeyMatch[1])) {
      return { apiKey: apiKeyMatch[1].trim(), authToken: '' };
    }
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (token && !isUnexpandedPlaceholder(token)) {
      if (token.startsWith('tomo_ak_')) {
        return { apiKey: token, authToken: '' };
      }
      return { apiKey: '', authToken: token };
    }
  }

  if (typeof query.token === 'string' && query.token.trim()) {
    const token = query.token.trim();
    if (!isUnexpandedPlaceholder(token)) {
      if (token.startsWith('tomo_ak_')) {
        return { apiKey: token, authToken: '' };
      }
      return { apiKey: '', authToken: token };
    }
  }

  if (fallback.apiKey) {
    return { apiKey: fallback.apiKey, authToken: '' };
  }
  return { apiKey: '', authToken: fallback.authToken || '' };
}

export function hasRequiredScope(grantedScopes: string[], requiredScope?: string): boolean {
  if (!requiredScope || !requiredScope.trim()) return true;
  const target = requiredScope.trim().toLowerCase();
  for (const raw of grantedScopes || []) {
    const s = String(raw).trim().toLowerCase();
    if (s === '*' || s === 'api' || s === target) {
      return true;
    }
  }
  return false;
}

export async function verifyApiKeyWithGo(
  rawKey: string,
  opts: {
    goApiBase?: string;
    requiredScope?: string;
    cacheTtlMs?: number;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<ApiKeyVerifyResult> {
  const trimmed = rawKey.trim();
  if (!trimmed) {
    return { ok: false, status: 401, message: 'API key is missing' };
  }

  const cacheTtlMs = opts.cacheTtlMs ?? config.apiKey.cacheTtlMs;
  const cacheKey = hashKey(trimmed);
  if (cacheTtlMs > 0) {
    const cached = verifyCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      if (!hasRequiredScope(cached.info.scopes, opts.requiredScope)) {
        return {
          ok: false,
          status: 403,
          message: `API key lacks required scope '${opts.requiredScope}'`,
        };
      }
      return { ok: true, info: cached.info };
    }
    if (cached) {
      verifyCache.delete(cacheKey);
    }
  }

  const goApiBase = (opts.goApiBase || config.apiKey.goApiBase).replace(/\/+$/, '');
  const timeoutMs = opts.timeoutMs ?? config.apiKey.verifyTimeoutMs;
  const fetchFn = opts.fetchImpl ?? fetch;

  try {
    const res = await fetchFn(`${goApiBase}/auth/api-keys/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': trimmed,
      },
      body: JSON.stringify({ api_key: trimmed }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 401 || res.status === 403) {
      return { ok: false, status: 401, message: 'Invalid or expired API key' };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: 502,
        message: `Go API key verification returned HTTP ${res.status}`,
      };
    }

    const body = (await res.json()) as { data?: VerifiedApiKeyInfo } & Partial<VerifiedApiKeyInfo>;
    const info = (body && typeof body === 'object' && 'data' in body && body.data
      ? body.data
      : body) as VerifiedApiKeyInfo;

    if (!info || !info.valid) {
      return { ok: false, status: 401, message: 'Invalid or expired API key' };
    }

    if (cacheTtlMs > 0) {
      if (verifyCache.size >= MAX_CACHE_ENTRIES) {
        const firstKey = verifyCache.keys().next().value;
        if (firstKey !== undefined) verifyCache.delete(firstKey);
      }
      verifyCache.set(cacheKey, {
        info,
        expiresAt: Date.now() + cacheTtlMs,
      });
    }

    if (!hasRequiredScope(info.scopes || [], opts.requiredScope)) {
      return {
        ok: false,
        status: 403,
        message: `API key lacks required scope '${opts.requiredScope}'`,
      };
    }

    return { ok: true, info };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      status: 502,
      message: `Unable to reach Go API key verification endpoint: ${msg}`,
    };
  }
}

export function createApiKeyGuard(opts: { required: boolean; scope?: string }) {
  return async function apiKeyGuard(request: FastifyRequest, reply: FastifyReply) {
    const creds = extractAuthCredentials(
      request.headers,
      (request.query as Record<string, unknown>) || {},
      { apiKey: config.apiKey.defaultApiKey },
    );

    if (!creds.apiKey) {
      if (!opts.required) return;
      return reply.status(401).send({
        success: false,
        message: 'Unauthorized: provide X-Api-Key, Authorization: Bearer <tomo_ak_...>, or ?api_key=',
      });
    }

    const result = await verifyApiKeyWithGo(creds.apiKey, {
      requiredScope: opts.scope,
    });
    if (!result.ok) {
      return reply.status(result.status).send({
        success: false,
        message: result.message,
      });
    }
  };
}

export function getNodeApiKeyConfigSnapshot() {
  return {
    service: 'tomo-node',
    role: process.env.YHUB_ROLE || 'api',
    prefix: 'tomo_ak_',
    acceptedHeaders: [
      'X-Api-Key',
      'X-Agent-Api-Key',
      'Authorization: Bearer <key>',
      'Authorization: ApiKey <key>',
    ],
    acceptedQueryParams: ['api_key', 'token'],
    mcpEndpoints: ['/mcp', '/api/v1/mcp', '/node/api/v1/mcp', '/node/v1/mcp', '/node/mcp'],
    mcpVerifyEnabled: config.apiKey.verifyEnabled,
    translateRequireApiKey: config.apiKey.translateRequireApiKey,
    cacheTtlMs: config.apiKey.cacheTtlMs,
    verifyTimeoutMs: config.apiKey.verifyTimeoutMs,
    hasDefaultApiKey: Boolean(config.apiKey.defaultApiKey),
    goApiBase: config.apiKey.goApiBase,
    wsUrl: config.apiKey.wsUrl,
  };
}
