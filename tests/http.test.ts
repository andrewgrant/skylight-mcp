import { describe, it, expect, afterAll } from 'vitest';
import type { AddressInfo } from 'node:net';
import { McpServer } from '@modelcontextprotocol/server';
import { serveHttp, httpPortFromEnv, tokenMatches } from '../src/http.js';

const TOKEN = 'test-token-0123456789-0123456789-abcdef';

describe('httpPortFromEnv', () => {
  it('is undefined when unset', () => expect(httpPortFromEnv({})).toBeUndefined());
  it('parses a port', () => expect(httpPortFromEnv({ MCP_HTTP_PORT: '3000' })).toBe(3000));
  it('rejects junk', () => expect(() => httpPortFromEnv({ MCP_HTTP_PORT: 'abc' })).toThrow());
});

describe('tokenMatches', () => {
  it('accepts the exact bearer token', () => expect(tokenMatches(`Bearer ${TOKEN}`, TOKEN)).toBe(true));
  it('rejects a wrong or missing token', () => {
    expect(tokenMatches(undefined, TOKEN)).toBe(false);
    expect(tokenMatches(`Bearer ${TOKEN}x`, TOKEN)).toBe(false);
    expect(tokenMatches(TOKEN, TOKEN)).toBe(false);
  });
});

describe('serveHttp', () => {
  it('refuses a short token', () => {
    expect(() => serveHttp(() => new McpServer({ name: 't', version: '1' }), 0, { MCP_HTTP_TOKEN: 'short' })).toThrow();
  });

  const server = serveHttp(() => new McpServer({ name: 't', version: '1' }), 0, {
    MCP_HTTP_TOKEN: TOKEN,
    MCP_HTTP_HOST: '127.0.0.1',
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));
  const base = async () => {
    if (!server.listening) await new Promise((r) => server.once('listening', r));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };

  it('serves /health without auth', async () => {
    const res = await fetch(`${await base()}/health`);
    expect(res.status).toBe(200);
  });
  it('rejects /mcp without the token', async () => {
    const res = await fetch(`${await base()}/mcp`, { method: 'POST', body: '{}' });
    expect(res.status).toBe(401);
  });
  it('answers initialize with the token', async () => {
    const res = await fetch(`${await base()}/mcp`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${TOKEN}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2025-11-25',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } } }),
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('"serverInfo"');
  });
});
