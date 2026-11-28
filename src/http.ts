/**
 * Fork addition: streamable HTTP entry for running skylight-mcp as a
 * long-lived service (Docker). Upstream is stdio-only.
 *
 * - `POST/GET/DELETE /mcp` is the MCP endpoint, served by the SDK's
 *   `createMcpHandler` (stateless). Every request must carry
 *   `Authorization: Bearer $MCP_HTTP_TOKEN`; the server refuses to start
 *   without a token of at least 32 characters.
 * - `GET /health` is unauthenticated and only reports that the process is up
 *   (it does not call Skylight), for Docker and Mini Deploy health checks.
 *
 * All requests share one Skylight client getter (created by the factory's
 * closure in index.ts), so the token cache and single-flight login are shared.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import { createMcpHandler, type McpServerFactory } from '@modelcontextprotocol/server';

const MAX_BODY_BYTES = 4 * 1024 * 1024;

export function httpPortFromEnv(env: NodeJS.ProcessEnv = process.env): number | undefined {
  const raw = env.MCP_HTTP_PORT?.trim();
  if (!raw) return undefined;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`MCP_HTTP_PORT must be a port number, got "${raw}"`);
  }
  return port;
}

export function tokenMatches(header: string | undefined, token: string): boolean {
  if (!header?.startsWith('Bearer ')) return false;
  const given = Buffer.from(header.slice('Bearer '.length).trim());
  const want = Buffer.from(token);
  return given.length === want.length && timingSafeEqual(given, want);
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('body too large'), { status: 413 });
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

export function serveHttp(factory: McpServerFactory, port: number, env: NodeJS.ProcessEnv = process.env) {
  const token = env.MCP_HTTP_TOKEN?.trim() ?? '';
  if (token.length < 32) {
    throw new Error('MCP_HTTP_TOKEN must be set to a random string of at least 32 characters');
  }
  const host = env.MCP_HTTP_HOST?.trim() || '0.0.0.0';
  const handler = createMcpHandler(factory, {
    onerror: (error) => console.error('skylight-mcp: http serving error —', error.message),
  });

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    try {
      if (url.pathname === '/health' && req.method === 'GET') {
        return send(res, 200, { ok: true });
      }
      if (url.pathname !== '/mcp') return send(res, 404, { error: 'not found' });
      if (!tokenMatches(req.headers.authorization, token)) {
        res.setHeader('www-authenticate', 'Bearer');
        return send(res, 401, { error: 'unauthorized' });
      }

      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v === undefined) continue;
        for (const item of Array.isArray(v) ? v : [v]) headers.append(k, item);
      }
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      const body = hasBody ? await readBody(req) : undefined;
      const abort = new AbortController();
      res.on('close', () => abort.abort());
      const request = new Request(url, { method: req.method, headers, body: body ? new Uint8Array(body) : undefined, signal: abort.signal });

      const response = await handler.fetch(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) {
        Readable.fromWeb(response.body as import('node:stream/web').ReadableStream).pipe(res);
      } else {
        res.end();
      }
    } catch (error) {
      const status = (error as { status?: number }).status ?? 500;
      if (!res.headersSent) send(res, status, { error: status === 413 ? 'body too large' : 'internal error' });
      else res.destroy();
      if (status === 500) console.error('skylight-mcp: http request failed —', (error as Error).message);
    }
  });

  server.listen(port, host, () => {
    console.error(`skylight-mcp ready (http ${host}:${port}/mcp)`);
  });
  const shutdown = () => {
    server.close();
    void handler.close().finally(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  return server;
}
