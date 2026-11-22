import { expect, it } from 'bun:test';

import type { LinkedItem } from './link';
import { priorityItems, remoteItems } from './priority';
import type { Ticket } from './types';

it('treats linked items without a kind as staged tickets', () => {
  const item = { status: 'waiting' as const, updatedAt: '' };

  expect(priorityItems({ tickets: [item] }).waiting).toEqual([item]);
});

it('orders rows stamped at the same time by kind, staged work first, then by key', () => {
  const at = '2036-03-03T09:30:00.000Z';

  const row = (key: string, kind: Ticket['kind'] | undefined, status: 'blocked' | 'running') => ({
    key,
    kind,
    status,
    updatedAt: at,
  });

  const tickets = [row('TEST-9', 'coding', 'blocked'), row('TEST-1', 'general', 'blocked')];
  const chats = [row('chat-b', 'chat', 'blocked'), row('chat-a', 'chat', 'blocked')];
  const linked = row('TEST-5', undefined, 'blocked');
  const working = [row('chat-z', 'chat', 'running'), row('TEST-2', 'coding', 'running')];

  for (const order of [
    { tickets: [...chats, ...tickets, linked, ...working], chats: [] },
    { tickets: [...working].reverse(), chats: [...tickets, linked, ...chats].reverse() },
  ]) {
    const priority = priorityItems(order);

    expect(priority.waiting.map(({ key }) => key)).toEqual([
      'TEST-5',
      'TEST-9',
      'TEST-1',
      'chat-a',
      'chat-b',
    ]);
    expect(priority.working.map(({ key }) => key)).toEqual(['TEST-2', 'chat-z']);
  }
});

it("drops a linked instance's reply that reached the owner where they asked, keeping what an older instance sent", () => {
  const item = {
    key: 'chat-voice',
    summary: 'Kitchen lights',
    kind: 'chat',
    status: 'waiting',
    unseenCompletion: true,
    updatedAt: '2026-11-12T09:00:00.000Z',
  } as const;

  for (const origin of ['voice', 'discord'] as const) {
    expect(priorityItems({ tickets: [{ ...item, origin, repliedThere: true }] }).waiting).toEqual(
      [],
    );
    expect(priorityItems({ tickets: [{ ...item, origin }] }).waiting).toHaveLength(1);
  }

  expect(
    priorityItems({ tickets: [{ ...item, origin: 'cron', repliedThere: true }] }).waiting,
  ).toHaveLength(1);
  // An older instance says neither, and the title alone isn't proof.
  expect(priorityItems({ tickets: [item] }).waiting).toEqual([item]);
});

it("lists a linked orchestrator whose run waits on the owner as waiting, though it's idle itself", () => {
  const instance = { url: 'https://studio.example.test', name: 'Studio' };

  const orchestrator: LinkedItem = {
    key: 'chat-split',
    kind: 'chat',
    summary: 'Split the release',
    status: 'waiting',
    updatedAt: '2026-11-12T09:00:00.000Z',
    runs: [
      { key: 'chat-run', title: 'Write the notes', state: 'waiting', waiting: 'approval' },
      { key: 'chat-other', title: 'Tag it', state: 'working' },
    ],
  };

  const [item] = remoteItems([{ instance, items: [orchestrator] }]);

  expect(item?.runsWaiting).toEqual([
    { key: 'chat-run', summary: 'Write the notes', kind: 'approval' },
  ]);
  expect(priorityItems({ tickets: [item!] }).waiting.map(({ key }) => key)).toEqual(['chat-split']);
});
