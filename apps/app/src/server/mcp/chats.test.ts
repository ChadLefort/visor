import { expect, it } from 'bun:test';

import type { ConversationId } from '@earendil-works/pi-durable';

import { createMcpChats } from './chats';
import { createMemoryMcpClientRows } from './client-rows';
import { createMcpTokens } from './tokens';

// A board where each admitted key gets the next chat, and the owner can remove one.
const board = () => {
  const chats = new Map<string, number>();
  const removed = new Set<number>();
  let next = 10;

  return {
    remove: (chat: ConversationId) => removed.add(Number(chat)),
    admitted: () => [...chats.keys()],
    engine: () =>
      ({
        admit: async ({ key }: { key: string }) => {
          const known = chats.get(key);

          if (known === undefined || removed.has(known)) chats.set(key, next++);
        },
        conversationFor: async (key: string) => ({ id: chats.get(key) }),
      }) as never,
    harness: () =>
      ({
        snapshot: async (_doc: unknown, chat: number) =>
          [...chats.values()].includes(chat) && !removed.has(chat) ? { item: {} } : undefined,
      }) as never,
  };
};

it('gives each client the one chat its token names, and a new one once the owner removed it', async () => {
  const { engine, harness, remove, admitted } = board();
  const tokens = createMcpTokens(createMemoryMcpClientRows());
  const chatFor = createMcpChats({ engine, harness, clients: tokens.clients, owner: {} as never });

  const { token } = await tokens.clients.create({ name: 'Claude Code', tier: 'act' });
  const other = await tokens.clients.create({ name: 'claude-code', tier: 'act' });
  const identity = async (value = token) => (await tokens.identify(value))!;

  const first = await chatFor(await identity());

  expect(await chatFor(await identity())).toBe(first);
  // A name that reads alike is still another client, with a chat of its own.
  expect(await chatFor(await identity(other.token))).not.toBe(first);
  expect(admitted()).toHaveLength(2);

  remove(first);

  const second = await chatFor(await identity());

  expect(second).not.toBe(first);
  expect(await chatFor(await identity())).toBe(second);
});

it("keeps an Antigravity turn's calls in the chat its token was made for", async () => {
  const { engine, harness, admitted } = board();
  const tokens = createMcpTokens(createMemoryMcpClientRows());
  const chatFor = createMcpChats({ engine, harness, clients: tokens.clients, owner: {} as never });
  const identity = await tokens.identify(tokens.openChat(7 as ConversationId));

  expect(await chatFor(identity!)).toBe(7 as ConversationId);
  expect(admitted()).toEqual([]);
});
