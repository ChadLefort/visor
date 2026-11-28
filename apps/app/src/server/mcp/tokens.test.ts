import { expect, it } from 'bun:test';

import type { ConversationId } from '@earendil-works/pi-durable';

import { createMemoryMcpClientRows } from './client-rows';
import { bearerToken, createMcpTokens } from './tokens';

const chat = (id: number) => id as ConversationId;

it('names a chat by the token its Antigravity server was handed, until that server closes', async () => {
  const tokens = createMcpTokens(createMemoryMcpClientRows());
  const first = tokens.openChat(chat(7));
  const other = tokens.openChat(chat(8));

  expect(first).toMatch(/^vmcp_[\w-]{43}$/);
  expect(await tokens.identify(first)).toMatchObject({ kind: 'chat', conversationId: chat(7) });
  expect(await tokens.identify(other)).toMatchObject({ kind: 'chat', conversationId: chat(8) });

  // A chat's next server gets a token of its own, and the last one stops working.
  const second = tokens.openChat(chat(7));

  expect(await tokens.identify(first)).toBeUndefined();
  expect(await tokens.identify(second)).toMatchObject({ conversationId: chat(7) });

  // The first server closing late takes back its own token, not the one its chat has now.
  tokens.closeChat(first);

  expect(await tokens.identify(second)).toMatchObject({ conversationId: chat(7) });

  tokens.closeChat(second);

  expect(await tokens.identify(second)).toBeUndefined();
  expect(await tokens.identify(other)).toMatchObject({ conversationId: chat(8) });

  tokens.closeChats();

  expect(await tokens.identify(other)).toBeUndefined();
});

it('lets a client in by the token shown once, keeps only its hash, and stops at once when revoked', async () => {
  const rows = createMemoryMcpClientRows();
  const tokens = createMcpTokens(rows);
  const { client, token } = await tokens.clients.create({ name: 'Claude Code', tier: 'read' });

  expect(JSON.stringify(await rows.all())).not.toContain(token);
  expect(await tokens.clients.list()).toEqual([client]);
  expect(await tokens.identify(token)).toMatchObject({
    kind: 'client',
    tier: 'read',
    client: { name: 'Claude Code' },
  });

  await expect(tokens.clients.create({ name: 'Claude Code', tier: 'act' })).rejects.toThrow(
    'already exists',
  );

  for (const wrong of [undefined, '', 'vmcp_', `${token}x`, token.slice(5)])
    expect(await tokens.identify(wrong)).toBeUndefined();

  expect(await tokens.clients.revoke('Claude Code')).toBe(true);
  expect(await tokens.identify(token)).toBeUndefined();
  expect(await tokens.clients.revoke('Claude Code')).toBe(false);
});

it("writes a client's last use once a minute, not with every call", async () => {
  let now = 1_000_000;
  const rows = createMemoryMcpClientRows();
  const tokens = createMcpTokens(rows, () => now);
  const { token } = await tokens.clients.create({ name: 'Codex', tier: 'act' });
  const lastUsed = async () => (await tokens.clients.list())[0]?.lastUsedAt;

  await tokens.identify(token);

  expect(await lastUsed()).toBe(1_000_000);

  now += 30_000;
  await tokens.identify(token);

  expect(await lastUsed()).toBe(1_000_000);

  now += 31_000;
  await tokens.identify(token);

  expect(await lastUsed()).toBe(1_061_000);
});

it('reads a token only from a Bearer header', () => {
  const request = (authorization?: string) =>
    new Request('http://127.0.0.1/api/mcp', { headers: authorization ? { authorization } : {} });

  expect(bearerToken(request('Bearer vmcp_abc'))).toBe('vmcp_abc');
  expect(bearerToken(request('Basic vmcp_abc'))).toBeUndefined();
  expect(bearerToken(request())).toBeUndefined();
});
