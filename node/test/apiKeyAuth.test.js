import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearApiKeyVerifyCache,
  extractAuthCredentials,
  hasRequiredScope,
  verifyApiKeyWithGo,
} from '../dist/auth/apiKeyAuth.js';

test('extractAuthCredentials handles headers, query params, placeholders, and fallbacks', () => {
  assert.deepEqual(
    extractAuthCredentials({ 'x-api-key': 'tomo_ak_abc' }, {}),
    { apiKey: 'tomo_ak_abc', authToken: '' },
  );

  assert.deepEqual(
    extractAuthCredentials({ authorization: 'Bearer tomo_ak_bearer' }, {}),
    { apiKey: 'tomo_ak_bearer', authToken: '' },
  );

  assert.deepEqual(
    extractAuthCredentials({ authorization: 'ApiKey tomo_ak_scheme' }, {}),
    { apiKey: 'tomo_ak_scheme', authToken: '' },
  );

  assert.deepEqual(
    extractAuthCredentials({ authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.a.b' }, {}),
    { apiKey: '', authToken: 'eyJhbGciOiJIUzI1NiJ9.a.b' },
  );

  assert.deepEqual(
    extractAuthCredentials({ 'x-api-key': '${TOMO_API_KEY}' }, {}, { apiKey: 'tomo_ak_default' }),
    { apiKey: 'tomo_ak_default', authToken: '' },
  );
});

test('hasRequiredScope matches exact, wildcard, and broad api scopes', () => {
  assert.equal(hasRequiredScope(['mcp'], 'mcp'), true);
  assert.equal(hasRequiredScope(['api'], 'mcp'), true);
  assert.equal(hasRequiredScope(['*'], 'translate'), true);
  assert.equal(hasRequiredScope(['translate'], 'mcp'), false);
  assert.equal(hasRequiredScope(['translate'], undefined), true);
});

test('verifyApiKeyWithGo caches valid responses and enforces scope', async () => {
  clearApiKeyVerifyCache();
  let calls = 0;

  const mockFetch = async () => {
    calls += 1;
    return new Response(
      JSON.stringify({
        success: true,
        data: {
          valid: true,
          key_id: 'key-1',
          name: 'mcp-test',
          key_prefix: 'tomo_ak_1234',
          user_id: 'user-1',
          email: 'admin@tomo.app',
          role: 'ADMIN',
          scopes: ['mcp'],
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const r1 = await verifyApiKeyWithGo('tomo_ak_test_cache_1', {
    goApiBase: 'http://127.0.0.1:8080/api/v1',
    requiredScope: 'mcp',
    cacheTtlMs: 30_000,
    fetchImpl: mockFetch,
  });
  assert.equal(r1.ok, true);
  assert.equal(calls, 1);

  // Second call hits SHA-256 cache (no extra fetch)
  const r2 = await verifyApiKeyWithGo('tomo_ak_test_cache_1', {
    goApiBase: 'http://127.0.0.1:8080/api/v1',
    requiredScope: 'mcp',
    cacheTtlMs: 30_000,
    fetchImpl: mockFetch,
  });
  assert.equal(r2.ok, true);
  assert.equal(calls, 1);

  // Missing scope returns 403 even on cached entry
  const r3 = await verifyApiKeyWithGo('tomo_ak_test_cache_1', {
    goApiBase: 'http://127.0.0.1:8080/api/v1',
    requiredScope: 'translate',
    cacheTtlMs: 30_000,
    fetchImpl: mockFetch,
  });
  assert.equal(r3.ok, false);
  if (!r3.ok) {
    assert.equal(r3.status, 403);
  }
});
