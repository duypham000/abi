import { FastifyPluginAsync } from 'fastify';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { config as nodeConfig } from '../config.js';
import {
  extractAuthCredentials,
  verifyApiKeyWithGo,
  type ExtractedCredentials,
} from '../auth/apiKeyAuth.js';
import { getMcpConfig } from './config.js';
import { GoClient } from './goClient.js';
import { createTomoMcpServer } from './server.js';

export type { ExtractedCredentials };
export { extractAuthCredentials };

const mcpRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post('/mcp', async (request, reply) => {
    const cfg = getMcpConfig();
    const creds = extractAuthCredentials(
      request.headers,
      (request.query as Record<string, unknown>) || {},
      cfg,
    );
    if (!creds.apiKey && !creds.authToken) {
      return reply.status(401).send({
        jsonrpc: '2.0',
        error: {
          code: -32001,
          message:
            'Unauthorized: provide X-Api-Key, Authorization: Bearer <api_key|jwt>, ?api_key=, or TOMO_API_KEY',
        },
        id: null,
      });
    }

    if (creds.apiKey && nodeConfig.apiKey.verifyEnabled) {
      const verification = await verifyApiKeyWithGo(creds.apiKey, {
        goApiBase: cfg.apiBase,
        requiredScope: 'mcp',
      });
      if (!verification.ok) {
        return reply.status(verification.status === 403 ? 403 : 401).send({
          jsonrpc: '2.0',
          error: {
            code: -32001,
            message: verification.message,
          },
          id: null,
        });
      }
    }

    const goClient = new GoClient({
      apiBase: cfg.apiBase,
      apiKey: creds.apiKey,
      authToken: creds.authToken,
      yjsSecret: cfg.yjsSecret,
    });
    const mcpServer = createTomoMcpServer(goClient);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    reply.raw.setHeader('Access-Control-Allow-Origin', '*');
    reply.raw.setHeader(
      'Access-Control-Expose-Headers',
      'Mcp-Session-Id',
    );
    reply.hijack();

    try {
      await mcpServer.connect(transport);
      await transport.handleRequest(request.raw, reply.raw, request.body);
      reply.raw.on('close', () => {
        void transport.close();
        void mcpServer.close();
      });
    } catch (err) {
      fastify.log.error({ err }, '[tomo-node-mcp] request failed');
      if (!reply.raw.headersSent) {
        reply.raw.writeHead(500, { 'Content-Type': 'application/json' });
        reply.raw.end(
          JSON.stringify({
            jsonrpc: '2.0',
            error: { code: -32603, message: 'Internal server error' },
            id: null,
          }),
        );
      }
    }
  });

  fastify.get('/mcp', async (_request, reply) => {
    reply.header('Allow', 'POST, DELETE');
    return reply.status(405).send({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed on stateless MCP endpoint; use POST.',
      },
      id: null,
    });
  });

  fastify.delete('/mcp', async (_request, reply) => {
    return reply.status(204).send();
  });
};

export default mcpRoutes;
