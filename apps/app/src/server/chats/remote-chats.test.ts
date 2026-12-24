import { afterEach, expect, setSystemTime, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';
import type { LinkMember } from '@visor/shared/link/link';

import { ItemDoc } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';

import { createLinkedChats } from './linked-chats';
import { createRemoteChats } from './remote-chats';

const MAC: LinkMember = { url: 'https://pi-mac.example.test', name: 'Mac' };
const STUDIO: LinkMember = { url: 'https://visor-studio.example.test', name: 'Studio' };

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();

  setSystemTime();
});

const fixture = async (away: string[] = []) => {
  setSystemTime(1000);

  const harness = await Harness.open(
    new MemoryStorage(),
    { registry: createRegistry(), models: createModels() },
    BACKGROUND_CONTEXT,
  );

  cleanups.push(() => harness.close(BACKGROUND_CONTEXT));

  const conversation = await harness.root(BACKGROUND_CONTEXT);

  await harness.commit(async (tx) => {
    const doc = await tx.doc(ItemDoc, conversation.id);

    doc.item = {
      key: 'chat-1',
      kind: 'chat',
      summary: 'Origin',
    } as StoredItem;
  }, BACKGROUND_CONTEXT);

  const asked: string[] = [];

  const remote = createRemoteChats({
    conversationFor: async () => conversation,
    harness: () => harness,
    other: (url) => [MAC, STUDIO].find((member) => member.url === url),
    ask: async (url) => {
      asked.push(url);

      return { chats: [] };
    },
    isAway: (url) => away.includes(url),
    context: BACKGROUND_CONTEXT,
  });

  return {
    remote,
    asked,
    advance: (ms: number) => {
      setSystemTime(Date.now() + ms);
    },
  };
};

const reportFor = (chat: { key: string; summary: string }, state = 'idle:1') => ({
  origin: 'chat-1',
  chat,
  state,
  report: 'Done.',
});

test('a start replay after the remote chat reported does not hold back other reports', async () => {
  const { remote, advance } = await fixture();
  const macChat = { key: 'chat-mac', summary: 'Audit' };
  const studioChat = { key: 'chat-studio', summary: 'Check' };

  await remote.record('chat-1', { ...STUDIO, ...studioChat });
  expect((await remote.note(MAC, reportFor(macChat))).round).toBeUndefined();

  advance(500);
  await remote.record('chat-1', { ...MAC, ...macChat });

  advance(500);
  expect((await remote.note(STUDIO, reportFor(studioChat))).round).toEqual(['Studio', 'Mac']);
});

test('a real continue marks an already-reported remote chat pending until it reports again', async () => {
  const { remote, advance } = await fixture();
  const macChat = { key: 'chat-mac', summary: 'Audit' };
  const studioChat = { key: 'chat-studio', summary: 'Check' };

  await remote.record('chat-1', { ...MAC, ...macChat });
  expect((await remote.note(MAC, reportFor(macChat))).round).toEqual(['Mac']);

  advance(500);
  await remote.record('chat-1', { ...MAC, ...macChat }, true);
  await remote.record('chat-1', { ...STUDIO, ...studioChat });

  expect((await remote.note(STUDIO, reportFor(studioChat))).round).toBeUndefined();
  expect((await remote.note(MAC, reportFor(macChat, 'idle:2'))).round).toEqual(['Mac', 'Studio']);
});

test('a message holds others back until it is covered, for no longer than a round, however it is retried', async () => {
  const { remote, advance } = await fixture();
  const macChat = { key: 'chat-mac', summary: 'Audit' };
  const more = { ...MAC, ...macChat, message: 'second' };
  const covering = (heard: string[], state: string) => ({ ...reportFor(macChat, state), heard });

  await remote.record('chat-1', { ...MAC, ...macChat });
  await remote.record('chat-1', more, true);
  expect((await remote.note(MAC, covering([], 'idle:1'))).round).toBeUndefined();
  expect((await remote.note(MAC, covering(['second'], 'idle:2'))).round).toEqual(['Mac']);

  await remote.record('chat-1', more, true);
  await remote.record('chat-1', { ...STUDIO, key: 'chat-studio', summary: 'Check' });
  expect(
    (await remote.note(STUDIO, reportFor({ key: 'chat-studio', summary: 'Check' }))).round,
  ).toEqual(['Studio']);

  await remote.record('chat-1', { ...more, message: 'third' }, true);
  advance(2 * 60 * 60_000);
  expect((await remote.note(MAC, covering(['second'], 'idle:3'))).round).toEqual(['Mac']);
});

test('startOn passes continue through to remote.record so only carries-on re-mark pending', async () => {
  const { remote } = await fixture();
  const macChat = { key: 'chat-mac', summary: 'Audit' };
  const studioChat = { key: 'chat-studio', summary: 'Check' };

  const linked = createLinkedChats({
    link: () => ({
      other: () => MAC,
      named: () => MAC,
      ask: async () => macChat,
    }),
    start: async () => {
      throw new Error('unused');
    },
    projectFor: async () => undefined,
    track: async () => undefined,
    deliver: async () => undefined,
    from: {} as never,
    remote,
  });

  const origin = { key: 'chat-1', summary: 'Origin', path: '/chat/chat-1' };

  await remote.record('chat-1', { ...STUDIO, ...studioChat });
  expect((await remote.note(MAC, reportFor(macChat))).round).toBeUndefined();

  await linked.startOn('Mac', { prompt: 'Audit', origin });
  expect((await remote.note(STUDIO, reportFor(studioChat))).round).toEqual(['Studio', 'Mac']);

  await linked.startOn('Mac', { prompt: 'Follow up', origin, continue: macChat.key });
  await remote.record('chat-1', { ...STUDIO, ...studioChat });
  expect((await remote.note(STUDIO, reportFor(studioChat, 'idle:2'))).round).toBeUndefined();
});

test('a chat on an instance known to be away is listed without asking it', async () => {
  const { remote, asked } = await fixture([MAC.url]);

  await remote.record('chat-1', { ...MAC, key: 'chat-mac', summary: 'Audit' });
  await remote.record('chat-1', { ...STUDIO, key: 'chat-studio', summary: 'Check' });

  expect(await remote.list('chat-1')).toEqual([
    { instance: MAC, key: 'chat-mac', summary: 'Audit', number: 1 },
  ]);
  expect(asked).toEqual([STUDIO.url]);
});

test('a removed chat that still owed an answer closes the round others waited in', async () => {
  const { remote } = await fixture();
  const macChat = { key: 'chat-mac', summary: 'Audit' };
  const studioChat = { key: 'chat-studio', summary: 'Check' };
  const removed = { ...reportFor(macChat, 'removed'), removed: true as const };

  await remote.record('chat-1', { ...MAC, ...macChat });
  await remote.record('chat-1', { ...STUDIO, ...studioChat });
  expect((await remote.note(STUDIO, reportFor(studioChat))).round).toBeUndefined();
  expect(await remote.note(MAC, removed)).toEqual({ round: ['Mac', 'Studio'], tells: true });
  expect(await remote.note(MAC, removed)).toEqual({ round: [], tells: false });
  expect(await remote.note(MAC, { ...removed, owed: true })).toMatchObject({ tells: true });
});

test('a removed chat that owed nothing is silent, unless a report was held for a silent chat', async () => {
  const { remote, advance } = await fixture();
  const macChat = { key: 'chat-mac', summary: 'Audit' };
  const macOther = { key: 'chat-mac-2', summary: 'Views' };
  const studioChat = { key: 'chat-studio', summary: 'Check' };
  const removed = { ...reportFor(macChat, 'removed'), removed: true as const };

  await remote.record('chat-1', { ...MAC, ...macChat });
  await remote.note(MAC, reportFor(macChat));
  await remote.record('chat-1', { ...MAC, ...macOther });
  await remote.record('chat-1', { ...STUDIO, ...studioChat });
  await remote.note(STUDIO, reportFor(studioChat));
  expect(await remote.note(MAC, removed)).toEqual({ round: undefined, tells: false });

  advance(2 * 60 * 60_000);
  expect(await remote.note(MAC, removed)).toEqual({ round: ['Studio'], tells: true });
});
