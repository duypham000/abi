// tomo-node `api` role — Fastify HTTP service. Currently hosts the translate
// dictionary endpoint; the home for future Node REST APIs.
//
// Read here:
//   PORT                  default 8006
//   CACHE_TTL_SECONDS     parsed translation cache TTL (default 3 days)
//   RATE_LIMIT_WINDOW_MS  per-IP window (default 60000)
//   RATE_LIMIT_MAX        per-IP max requests / window (default 15)
//   CORS_ORIGIN           allowed origin(s) (default "*")
//   DEFAULT_SOURCE_LANG / DEFAULT_TARGET_LANG  fallback languages

import { readFileSync } from 'node:fs';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { config } from '../config.js';
import { getNodeApiKeyConfigSnapshot } from '../auth/apiKeyAuth.js';
import translateRoutes from '../translate/routes/translate.route.js';
import mcpRoutes from '../mcp/routes.js';

const startedAt = new Date().toISOString();
let buildTime = 'dev';
try {
  const buildInfo = JSON.parse(
    readFileSync(new URL('../build-info.json', import.meta.url), 'utf8'),
  ) as { buildTime?: string };
  if (buildInfo.buildTime) {
    buildTime = buildInfo.buildTime;
  }
} catch {
  // build-info.json is only generated during Docker/CI builds
}

const fastify = Fastify({
  logger: true,
  bodyLimit: 10 * 1024 * 1024,
  // Behind Kong/nginx — read the real client IP from X-Forwarded-For so the
  // per-IP rate limiter keys on the caller, not the proxy.
  trustProxy: true,
});

await fastify.register(cors, {
  origin: config.corsOrigin,
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Api-Key',
    'X-Agent-Api-Key',
    'Mcp-Session-Id',
    'MCP-Protocol-Version',
    'Accept',
    'Origin',
    'X-Requested-With',
  ],
  exposedHeaders: ['Mcp-Session-Id'],
});

// Liveness check (support both root /health and prefixed /node/health)
fastify.get('/health', async () => ({ status: 'ok' }));
fastify.get('/node/health', async () => ({ status: 'ok' }));

// CI/CD verification endpoint (unthrottled across all prefixes)
const cicdTestHandler = async () => ({
  success: true,
  status: 'ok',
  cicd: 'verified',
  service: 'tomo-node',
  role: 'api',
  version: 'cicd-test-v1',
  buildTime,
  startedAt,
  timestamp: new Date().toISOString(),
});
for (const path of [
  '/cicd-test',
  '/node/cicd-test',
  '/api/v1/cicd-test',
  '/node/api/v1/cicd-test',
  '/node/v1/cicd-test',
]) {
  fastify.get(path, cicdTestHandler);
}

// API key runtime configuration snapshot (non-secret)
const apiKeyConfigHandler = async () => ({
  success: true,
  data: getNodeApiKeyConfigSnapshot(),
});
for (const path of [
  '/api/v1/api-keys/config',
  '/node/api/v1/api-keys/config',
  '/node/v1/api-keys/config',
  '/node/api-keys/config',
]) {
  fastify.get(path, apiKeyConfigHandler);
}

// Translate routes (support both standard /api/v1 and prefixed /node/api/v1, /node/v1, /node)
await fastify.register(translateRoutes, { prefix: '/api/v1' });
await fastify.register(translateRoutes, { prefix: '/node/api/v1' });
await fastify.register(translateRoutes, { prefix: '/node/v1' });
await fastify.register(translateRoutes, { prefix: '/node' });

// Streamable HTTP MCP routes
await fastify.register(mcpRoutes);
await fastify.register(mcpRoutes, { prefix: '/api/v1' });
await fastify.register(mcpRoutes, { prefix: '/node/api/v1' });
await fastify.register(mcpRoutes, { prefix: '/node/v1' });
await fastify.register(mcpRoutes, { prefix: '/node' });

try {
  await fastify.listen({ port: config.port, host: '0.0.0.0' });
  fastify.log.info(
    `[tomo-node-api] listening on :${config.port} — try /api/v1/translate?q=run&sl=en&tl=vi`,
  );
} catch (err) {
  fastify.log.error(err);
  process.exit(1);
}
