import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import type { JsonRpcMessage } from '@earendil-works/pi-mcp';
import { createInMemoryTransportPair } from '@earendil-works/pi-mcp/testing';

import { createMcpServers, readMcpConfig } from './servers';

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

type FakeTransport = ReturnType<typeof createInMemoryTransportPair>['server'];

const fakeServer = (tools: string[], opened?: (server: FakeTransport) => void) => () => {
  const { client, server } = createInMemoryTransportPair();

  const reply = (id: unknown, result: unknown) =>
    void server.send({ jsonrpc: '2.0', id, result } as JsonRpcMessage);

  server.onMessage((message) => {
    if (!('id' in message) || !('method' in message)) return;

    if (message.method === 'initialize') {
      reply(message.id, {
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'fake', version: '1.0.0' },
      });
    } else if (message.method === 'tools/list' && tools.length === 0) {
      void server.send({
        jsonrpc: '2.0',
        id: message.id,
        error: { code: -32_000, message: 'Not now.' },
      });
    } else if (message.method === 'tools/list') {
      reply(message.id, {
        tools: tools.map((name) => ({
          name,
          description: `The ${name} tool`,
          inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
        })),
      });
    } else if (message.method === 'tools/call') {
      reply(message.id, {
        content: [{ type: 'text', text: `called ${JSON.stringify(message.params)}` }],
      });
    }
  });
  void server.start();
  opened?.(server);

  return client;
};

type McpServerConfig = ReturnType<typeof readMcpConfig>[number];

const config = (name: string, extra: Partial<McpServerConfig> = {}): McpServerConfig =>
  ({
    name,
    exposure: 'codemode',
    toolExposure: {},
    timeoutMs: 5000,
    transport: 'stdio',
    command: 'unused',
    args: [],
    ...extra,
  }) as McpServerConfig;

it("reads Pi's mcp.json, expanding variables and skipping disabled entries", async () => {
  const dir = await mkdtemp(join(tmpdir(), 'visor-mcp-'));

  directories.push(dir);
  await writeFile(
    join(dir, 'mcp.json'),
    JSON.stringify({
      mcpServers: {
        grafana: { command: 'uvx', args: ['mcp-grafana'], env: { TOKEN: '${GRAFANA_TOKEN}' } },
        docs: {
          url: 'https://docs.example/mcp',
          exposure: 'direct',
          headers: { Authorization: 'Bearer ${DOCS}' },
          timeout: 5,
        },
        off: { command: 'x', enabled: false },
        'bad name': { command: 'x' },
        visor: { url: 'http://127.0.0.1:4310/api/mcp', headers: { Authorization: 'Bearer t' } },
        byName: { url: 'http://localhost:4310/api/mcp' },
        shared: { url: 'https://visor.example/api/mcp' },
        neighbour: { url: 'http://127.0.0.1:4311/mcp' },
      },
    }),
  );

  const own = { origin: 'https://visor.example', port: 4310 };
  const servers = readMcpConfig(dir, own, { GRAFANA_TOKEN: 'g', DOCS: 'd' });

  expect(servers.map(({ name }) => name)).toEqual(['grafana', 'docs', 'neighbour']);
  expect(servers.slice(0, 2)).toEqual([
    {
      name: 'grafana',
      exposure: 'codemode',
      toolExposure: {},
      timeoutMs: 60_000,
      transport: 'stdio',
      command: 'uvx',
      args: ['mcp-grafana'],
      env: { TOKEN: 'g' },
    },
    {
      name: 'docs',
      exposure: 'direct',
      toolExposure: {},
      timeoutMs: 5000,
      transport: 'http',
      url: 'https://docs.example/mcp',
      headers: { Authorization: 'Bearer d' },
    },
  ]);
  expect(readMcpConfig(join(dir, 'missing'), own)).toEqual([]);
});

it("tells an mcp.json it can't read from one that isn't there", async () => {
  const dir = await mkdtemp(join(tmpdir(), 'visor-mcp-broken-'));
  const own = { origin: 'https://visor.example', port: 4310 };

  directories.push(dir);

  for (const broken of ['{"mcpServers": {', '{"mcpServers": []}']) {
    await writeFile(join(dir, 'mcp.json'), broken);
    expect(() => readMcpConfig(dir, own)).toThrow();
  }

  await writeFile(join(dir, 'mcp.json'), '{}');
  expect(readMcpConfig(dir, own)).toEqual([]);
});

it("keeps its servers while mcp.json can't be read, and still turns one off", async () => {
  let broken = false;

  const mcp = createMcpServers({
    servers: () => {
      if (broken) throw new SyntaxError('Unexpected end of JSON input');

      return [config('grafana'), config('docs')];
    },
    onChange: () => {},
    transport: fakeServer(['search']),
  });

  await mcp.sync();
  broken = true;
  await mcp.sync(['docs']);

  expect(mcp.extensions(true).map((extension) => extension.name)).toEqual(['durable.mcp.grafana']);
  expect(mcp.info().map((server) => [server.name, server.status])).toEqual([
    ['grafana', 'connected'],
    ['docs', 'off'],
  ]);
  await mcp.close();
});

it("keeps a server's tools when it can't list them again", async () => {
  let rejected = 0;
  let server: FakeTransport | undefined;

  const countRejection = () => {
    rejected++;
  };

  const tools = ['search'];

  const mcp = createMcpServers({
    servers: () => [config('grafana')],
    onChange: () => {},
    transport: fakeServer(tools, (opened) => {
      server = opened;
    }),
  });

  await mcp.sync();
  tools.length = 0;
  process.on('unhandledRejection', countRejection);

  try {
    await server?.send({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
    await setImmediate();
  } finally {
    process.off('unhandledRejection', countRejection);
  }

  expect(rejected).toBe(0);
  expect(mcp.info()).toMatchObject([{ status: 'connected', tools: 1 }]);
  await mcp.close();
});

it('picks a tool exposure by exact name, then pattern, then the server default', async () => {
  const mcp = createMcpServers({
    servers: () => [
      config('grafana', {
        exposure: 'deferred',
        toolExposure: { 'query_*': 'direct', query_loki_logs: 'hidden' },
      }),
    ],
    onChange: () => {},
    transport: fakeServer(['query_loki_logs', 'query_prometheus', 'list.dashboards']),
  });

  await mcp.sync();

  const tools = mcp.extensions(true).flatMap((extension) => extension.tools ?? []);

  expect(tools.map((tool) => [tool.name, tool.deferred])).toEqual([
    ['mcp__grafana__query_prometheus', undefined],
    ['mcp__grafana__list_dashboards', true],
  ]);
  await mcp.close();
});

it('connects enabled servers and offers their tools by exposure', async () => {
  let changes = 0;

  const mcp = createMcpServers({
    servers: () => [
      config('grafana', { description: 'Metrics and logs.' }),
      config('docs', { exposure: 'deferred' }),
      config('off'),
    ],
    onChange: () => changes++,
    transport: (server) => fakeServer(server.name === 'grafana' ? ['search', 'query'] : ['read'])(),
  });

  await mcp.sync(['off']);

  const extensions = mcp.extensions(true);
  const withCodemode = extensions.flatMap((extension) => extension.tools ?? []);

  expect(extensions.map((extension) => [extension.name, extension.namespace])).toEqual([
    ['durable.mcp.grafana', { name: 'grafana', description: 'Metrics and logs.' }],
    ['durable.mcp.docs', { name: 'docs', description: '' }],
  ]);
  expect(withCodemode.map((tool) => [tool.name, tool.callers, tool.deferred])).toEqual([
    ['mcp__grafana__search', ['tools'], undefined],
    ['mcp__grafana__query', ['tools'], undefined],
    ['mcp__docs__read', undefined, true],
  ]);
  expect(mcp.extensions(false).flatMap((extension) => extension.tools ?? [])[0]).toMatchObject({
    deferred: true,
  });
  expect(mcp.info().map((server) => [server.name, server.status, server.tools])).toEqual([
    ['grafana', 'connected', 2],
    ['docs', 'connected', 1],
    ['off', 'off', 0],
  ]);
  expect(changes).toBeGreaterThan(0);

  const result = await withCodemode[0]?.execute(
    { query: 'cpu' },
    {} as ToolExecutionApi,
    BACKGROUND_CONTEXT,
  );

  expect(result?.output).toEqual([
    { type: 'text', text: 'called {"name":"search","arguments":{"query":"cpu"}}' },
  ]);

  await mcp.sync(['off', 'docs']);
  expect(mcp.extensions(true).map((extension) => extension.name)).toEqual(['durable.mcp.grafana']);
  expect(
    mcp
      .extensions(true)
      .flatMap((extension) => extension.tools ?? [])
      .map((tool) => tool.name),
  ).toEqual(['mcp__grafana__search', 'mcp__grafana__query']);
  expect(mcp.info().map((server) => [server.name, server.status])).toEqual([
    ['grafana', 'connected'],
    ['docs', 'off'],
    ['off', 'off'],
  ]);
  await mcp.close();
});

it('reports a server that fails to connect without holding up the rest', async () => {
  const mcp = createMcpServers({
    servers: () => [config('broken'), config('grafana')],
    onChange: () => {},
    transport: (server) => {
      if (server.name === 'broken') throw new Error('uvx: command not found');

      return fakeServer(['search'])();
    },
  });

  await mcp.sync();

  expect(mcp.info()).toEqual([
    {
      name: 'broken',
      description: '',
      transport: 'stdio',
      status: 'error',
      tools: 0,
      error: 'uvx: command not found',
    },
    { name: 'grafana', description: '', transport: 'stdio', status: 'connected', tools: 1 },
  ]);
  await mcp.close();
});
