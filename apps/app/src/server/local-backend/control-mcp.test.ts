import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { createMemoryMcpClientRows } from '~/server/mcp/client-rows';
import { createMcpTokens } from '~/server/mcp/tokens';

import { runBackendCli } from './cli';
import { connectBackend, startBackendControl } from './control';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const fixture = async () => {
  const root = await realpath(await mkdtemp('/tmp/pbm-'));
  const database = join(root, 'state.sqlite');
  const tokens = createMcpTokens(createMemoryMcpClientRows());

  const control = await startBackendControl({
    root,
    database,
    origin: 'http://127.0.0.1:3141',
    assertOwner: async () => {},
    issueClaim: async () => ({ claim: 'fixture', expiresAt: Date.now() + 30_000 }),
    shutdown: async () => {},
    mcpClients: tokens.clients,
  });

  cleanup.push(async () => {
    await control.close();
    await rm(root, { recursive: true, force: true });
  });

  const lines: string[] = [];

  const cli = async (...args: string[]) => {
    lines.length = 0;
    await runBackendCli(['mcp', ...args, '--root', root], { log: (line) => lines.push(line) });

    return lines.join('\n');
  };

  return { root, database, tokens, cli };
};

it("lets a client in over the owner's control socket, shows its token once, and takes it out again", async () => {
  const { tokens, cli } = await fixture();

  const created = JSON.parse(
    await cli('token', 'create', 'Claude Code', '--tier', 'read', '--json'),
  );

  expect(created).toMatchObject({
    client: { name: 'Claude Code', tier: 'read' },
    endpoint: 'http://127.0.0.1:3141/api/mcp',
  });
  expect(await tokens.identify(created.token)).toMatchObject({ kind: 'client', tier: 'read' });

  // Asked for plainly, the token comes with where and how to send it.
  const shown = await cli('token', 'create', 'Codex');
  const [, token] = /Authorization: Bearer (vmcp_\S+)/.exec(shown) ?? [];

  expect(shown).toContain('Endpoint: http://127.0.0.1:3141/api/mcp');
  expect(await tokens.identify(token)).toMatchObject({ tier: 'act', client: { name: 'Codex' } });

  const listed = await cli('token', 'list');

  expect(listed).toContain('Claude Code  read');
  expect(listed).toContain('Codex  act');
  expect(listed).not.toContain('vmcp_');

  expect(await cli('token', 'revoke', 'Codex')).toBe('MCP client Codex was revoked.');
  expect(await tokens.identify(token)).toBeUndefined();
  expect(JSON.parse(await cli('token', 'list', '--json')).clients).toHaveLength(1);
});

it('says why it made or revoked nothing', async () => {
  const { cli } = await fixture();

  await cli('token', 'create', 'Pi');

  await expect(cli('token', 'create', 'Pi')).rejects.toThrow('already exists');
  await expect(cli('token', 'revoke', 'Nobody')).rejects.toThrow('No MCP client is named Nobody.');
  await expect(cli('token', 'create', 'x'.repeat(61))).rejects.toThrow('Expected mcp token');
  await expect(cli('token', 'create', 'Pi', '--tier', 'root')).rejects.toThrow(
    'Expected mcp token',
  );
  await expect(cli('token')).rejects.toThrow('Expected mcp token');
});

it('refuses a client the control socket was sent with no name worth keeping', async () => {
  const { root, database } = await fixture();
  const client = await connectBackend({ root, database });

  await expect(client?.createMcpClient({ name: ' ', tier: 'act' })).rejects.toThrow(
    'Name the client',
  );
  await expect(client?.createMcpClient({ name: 'Pi', tier: 'owner' as never })).rejects.toThrow(
    'Name the client',
  );
});
