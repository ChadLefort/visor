import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';
import type { Ticket } from '@visor/shared/types';

import {
  askOnSurface,
  clearMissed,
  failUnsettled,
  readSurfaceReplies,
  recordReplied,
  undelivered,
  withSurfaceReply,
} from './surface-replies';

const context = BACKGROUND_CONTEXT;

const chat: Ticket = {
  key: 'chat-discord',
  source: 'local',
  kind: 'chat',
  summary: 'Thermostat',
  description: '',
  conversationId: 'conversation-discord',
  mode: 'manual',
  status: 'waiting',
  stage: 'research',
  stages: [],
  results: [],
  origin: 'discord',
  completion: { id: 'run-1', at: '2026-11-12T09:00:00.000Z' },
  unseenCompletion: true,
  createdAt: '2026-11-12T08:00:00.000Z',
  updatedAt: '2026-11-12T09:00:00.000Z',
};

const store = async () => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    context,
  );

  const root = await harness.root(context);

  return {
    store: { root: () => root, context },
    read: () => readSurfaceReplies(harness, root, context),
    ask: (chat: string, asked: string) =>
      askOnSurface({ root: () => root, context }, chat, asked, async () => {}),
    seen: (chat: string) => root.commit((tx) => clearMissed(tx, root.id, chat), context),
    close: () => harness.close(context),
  };
};

test("marks a reply to the owner's message while it's on its way and once it's out, not after Visor's own turn", () => {
  const sent = '2026-11-12T09:00:05.000Z';

  expect(withSurfaceReply(chat, { [chat.key]: { asked: 'm1' } }).repliedThere).toBe(true);
  expect(withSurfaceReply(chat, { [chat.key]: { asked: 'm1', sent } }).repliedThere).toBe(true);

  // A report from a chat it started elsewhere, or a turn in the app, came after the reply.
  const later = { ...chat, completion: { id: 'run-2', at: '2026-11-12T10:00:00.000Z' } };

  expect(withSurfaceReply(later, { [chat.key]: { asked: 'm1', sent } })).toEqual(later);

  // Couldn't go out, or the owner never wrote there: the app tells them.
  expect(withSurfaceReply(chat, { [chat.key]: { asked: 'm1', failed: true } })).toEqual(chat);
  expect(withSurfaceReply(chat, {})).toEqual(chat);

  // An earlier reply never reached the owner, and they haven't opened the chat since.
  expect(withSurfaceReply(chat, { [chat.key]: { asked: 'm2', missed: true } })).toEqual(chat);

  // Turned into a Board card, its stages wait on the owner in the app.
  const card = { ...chat, kind: 'general', status: 'blocked' } as const;

  expect(withSurfaceReply(card, { [chat.key]: { asked: 'm1' } })).toEqual(card);
});

test('keeps whether each reply went out, leaving one the owner has asked past to the newer reply', async () => {
  const fixture = await store();

  try {
    await fixture.ask('chat-a', 'm1');
    await fixture.ask('chat-b', 'm2');
    await fixture.ask('chat-a', 'm3');
    // The first reply in chat-a settles after the owner wrote again.
    await recordReplied(fixture.store, 'chat-a', 'm1', '2026-11-12T09:00:05.000Z');
    await recordReplied(fixture.store, 'chat-b', 'm2', undefined);

    const replies = await fixture.read();

    expect(replies).toEqual({
      'chat-a': { asked: 'm3' },
      'chat-b': { asked: 'm2', failed: true },
    });
    expect(undelivered(replies)).toEqual(new Set(['chat-b']));
  } finally {
    await fixture.close();
  }
});

test('an answer that never reached the owner stays missed through later asks until they open the chat', async () => {
  const fixture = await store();

  try {
    await fixture.ask('chat-a', 'voice:1');
    // Home Assistant said "still on it", so the answer is only in the chat.
    await recordReplied(fixture.store, 'chat-a', 'voice:1', undefined);
    await fixture.ask('chat-a', 'voice:2');
    await recordReplied(fixture.store, 'chat-a', 'voice:2', '2026-11-12T09:00:05.000Z');

    const replies = await fixture.read();

    expect(replies).toEqual({
      'chat-a': { asked: 'voice:2', sent: '2026-11-12T09:00:05.000Z', missed: true },
    });
    expect(undelivered(replies)).toEqual(new Set(['chat-a']));

    await fixture.seen('chat-a');

    expect(await fixture.read()).toEqual({
      'chat-a': { asked: 'voice:2', sent: '2026-11-12T09:00:05.000Z' },
    });
  } finally {
    await fixture.close();
  }
});

test("a message that can't be passed on, and a voice wait a restart cut off, never reached the owner", async () => {
  const fixture = await store();

  try {
    await expect(
      askOnSurface(fixture.store, 'chat-a', 'm1', async () => {
        throw new Error('The chat is gone.');
      }),
    ).rejects.toThrow('The chat is gone.');

    await fixture.ask('chat-voice', 'voice:1');
    await fixture.ask('chat-done', 'voice:2');
    await recordReplied(fixture.store, 'chat-done', 'voice:2', '2026-11-12T09:00:05.000Z');
    // A Discord reply resumes with its durable task, so a restart leaves it be.
    await fixture.ask('chat-discord', '1234');
    await failUnsettled(fixture.store, 'voice:');

    expect(await fixture.read()).toEqual({
      'chat-a': { asked: 'm1', failed: true },
      'chat-voice': { asked: 'voice:1', failed: true },
      'chat-done': { asked: 'voice:2', sent: '2026-11-12T09:00:05.000Z' },
      'chat-discord': { asked: '1234' },
    });
  } finally {
    await fixture.close();
  }
});
