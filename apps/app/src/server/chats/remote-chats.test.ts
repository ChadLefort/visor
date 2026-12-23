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

const fixture = async () => {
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
      ownerReplied: true,
    } as StoredItem;
  }, BACKGROUND_CONTEXT);

  const remote = createRemoteChats({
    conversationFor: async () => conversation,
    harness: () => harness,
    other: (url) => [MAC, STUDIO].find((member) => member.url === url),
    ask: async () => ({ chats: [] }),
    context: BACKGROUND_CONTEXT,
  });

  return {
    remote,
    ownersWord: async () =>
      (await harness.snapshot(ItemDoc, conversation.id, BACKGROUND_CONTEXT))?.item?.ownerReplied,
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

test('what the owner wrote before a chat elsewhere asked for them does not answer it', async () => {
  const { remote, ownersWord } = await fixture();
  const macChat = { key: 'chat-mac', summary: 'Audit' };

  await remote.record('chat-1', { ...MAC, ...macChat });
  await remote.note(MAC, reportFor(macChat));
  expect(await ownersWord()).toBe(true);

  await remote.note(MAC, { ...reportFor(macChat, 'waiting:2'), waiting: 'question' });
  expect(await ownersWord()).toBeUndefined();
});

test('a start replay after the remote chat reported does not hold back other reports', async () => {
  const { remote, advance } = await fixture();
  const macChat = { key: 'chat-mac', summary: 'Audit' };
  const studioChat = { key: 'chat-studio', summary: 'Check' };

  await remote.record('chat-1', { ...STUDIO, ...studioChat });
  expect(await remote.note(MAC, reportFor(macChat))).toBeUndefined();

  advance(500);
  await remote.record('chat-1', { ...MAC, ...macChat });

  advance(500);
  expect(await remote.note(STUDIO, reportFor(studioChat))).toEqual(['Studio', 'Mac']);
});

test('a real continue marks an already-reported remote chat pending until it reports again', async () => {
  const { remote, advance } = await fixture();
  const macChat = { key: 'chat-mac', summary: 'Audit' };
  const studioChat = { key: 'chat-studio', summary: 'Check' };

  await remote.record('chat-1', { ...MAC, ...macChat });
  expect(await remote.note(MAC, reportFor(macChat))).toEqual(['Mac']);

  advance(500);
  await remote.record('chat-1', { ...MAC, ...macChat }, true);
  await remote.record('chat-1', { ...STUDIO, ...studioChat });

  expect(await remote.note(STUDIO, reportFor(studioChat))).toBeUndefined();
  expect(await remote.note(MAC, reportFor(macChat, 'idle:2'))).toEqual(['Mac', 'Studio']);
});

test('startOn passes continue through to remote.record so only carries-on re-mark pending', async () => {
  const { remote } = await fixture();
  const macChat = { key: 'chat-mac', summary: 'Audit' };
  const studioChat = { key: 'chat-studio', summary: 'Check' };

  const linked = createLinkedChats({
    link: () => ({
      other: (name) => (name === 'Mac' ? MAC : undefined),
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
  expect(await remote.note(MAC, reportFor(macChat))).toBeUndefined();

  await linked.startOn('Mac', { prompt: 'Audit', origin });
  expect(await remote.note(STUDIO, reportFor(studioChat))).toEqual(['Studio', 'Mac']);

  await linked.startOn('Mac', { prompt: 'Follow up', origin, continue: macChat.key });
  await remote.record('chat-1', { ...STUDIO, ...studioChat });
  expect(await remote.note(STUDIO, reportFor(studioChat, 'idle:2'))).toBeUndefined();
});
