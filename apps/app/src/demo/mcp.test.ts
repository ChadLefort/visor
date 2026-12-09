import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createMcpServers, readMcpConfig } from '~/server/mcp/servers';

import { createDemoMcp } from './mcp';

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

it('gives the demo one MCP server that fails to start and one that connects', async () => {
  const home = await mkdtemp(join(tmpdir(), 'visor-demo-mcp-'));

  directories.push(home);

  const agentDir = join(home, '.pi/agent');

  await createDemoMcp({ agentDir, home });

  const mcp = createMcpServers({
    servers: () => readMcpConfig(agentDir, { origin: 'http://127.0.0.1:1', port: 1 }),
    onChange: () => {},
  });

  try {
    await mcp.sync([]);

    const [broken, working] = mcp.info();

    expect(broken).toMatchObject({ name: 'turret-control', status: 'error' });
    expect(broken?.error).toBeTruthy();
    expect(working).toMatchObject({ name: 'chamber-docs', status: 'connected', tools: 2 });
  } finally {
    await mcp.close();
  }
});
