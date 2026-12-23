import { expect, test } from 'bun:test';

import type { Ticket } from '@visor/shared/chats/ticket';
import { LinkedItemsSchema } from '@visor/shared/link/link';

import { linkedItems, runsInVms } from './items';

const chat: Ticket = {
  key: 'chat-1',
  source: 'local',
  kind: 'chat',
  summary: 'Release',
  description: '',
  conversationId: 'conversation-1',
  mode: 'manual',
  status: 'waiting',
  stage: 'research',
  stages: [],
  results: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

test('a chat asking the owner goes to linked instances with its question', () => {
  const { items } = linkedItems({
    tickets: [],
    chats: [chat, { ...chat, key: 'chat-2', question: 'Force push now?' }],
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    doneTodos: 0,
    capabilities: { chrome: false },
  });

  expect(LinkedItemsSchema.parse({ items }).items).toEqual([
    {
      key: 'chat-2',
      summary: 'Release',
      status: 'waiting',
      kind: 'chat',
      question: 'Force push now?',
      readable: true,
      updatedAt: chat.updatedAt,
    },
  ]);
});

test("only a chat outside every project says another instance's frame may show it", () => {
  const { items } = linkedItems({
    tickets: [{ ...chat, key: 'TEST-2', kind: 'coding', status: 'running' }],
    chats: [
      { ...chat, key: 'chat-general', status: 'running' },
      { ...chat, key: 'chat-repo', status: 'running', repository: '/code/visor' },
    ],
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    doneTodos: 0,
    capabilities: { chrome: false },
  });

  expect(items.map(({ key, readable }) => [key, readable])).toEqual([
    ['TEST-2', undefined],
    ['chat-general', true],
    ['chat-repo', undefined],
  ]);
});

test('a chat another instance asked for shows there only while it works, never as needing the owner', () => {
  const linkedFrom = {
    instance: { url: 'https://mac.example.test', name: 'MacBook' },
    chat: { key: 'chat-origin', summary: 'Fix the login bug', path: '/chat/chat-origin' },
  };

  const { items } = linkedItems({
    tickets: [],
    chats: [
      { ...chat, key: 'chat-asked', question: 'Force push now?', linkedFrom },
      { ...chat, key: 'chat-blocked', status: 'blocked', linkedFrom },
      { ...chat, key: 'chat-working', status: 'running', linkedFrom },
    ],
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    doneTodos: 0,
    capabilities: { chrome: false },
  });

  expect(items.map(({ key }) => key)).toEqual(['chat-working']);
});

test("a chat whose chat on another instance waits on the owner goes out saying who's waiting", () => {
  const remoteWaiting = {
    instance: { url: 'https://glados.example.test', name: 'GLaDOS' },
    chat: { key: 'chat-remote', summary: 'Run the audit' },
    kind: 'question' as const,
  };

  const { items } = linkedItems({
    tickets: [],
    chats: [{ ...chat, remoteWaiting }],
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    doneTodos: 0,
    capabilities: { chrome: false },
  });

  expect(LinkedItemsSchema.parse({ items }).items).toEqual([
    {
      key: 'chat-1',
      summary: 'Release',
      status: 'waiting',
      kind: 'chat',
      remoteWaiting,
      readable: true,
      updatedAt: chat.updatedAt,
    },
  ]);
});

test('a reply that reached the owner where they asked goes to linked instances only while it works', () => {
  const there = { origin: 'voice', repliedThere: true } as const;

  const { items } = linkedItems({
    tickets: [],
    chats: [
      { ...chat, ...there, key: 'chat-finished', unseenCompletion: true },
      { ...chat, ...there, key: 'chat-asked', origin: 'discord', question: 'Which light?' },
      { ...chat, ...there, key: 'chat-working', status: 'running' },
      { ...chat, key: 'chat-missed', origin: 'discord', unseenCompletion: true },
      { ...chat, key: 'chat-cron', origin: 'cron', repliedThere: true, unseenCompletion: true },
    ],
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    doneTodos: 0,
    capabilities: { chrome: false },
  });

  expect(LinkedItemsSchema.parse({ items }).items).toEqual([
    {
      key: 'chat-working',
      summary: 'Release',
      status: 'running',
      kind: 'chat',
      origin: 'voice',
      repliedThere: true,
      readable: true,
      updatedAt: chat.updatedAt,
    },
    {
      key: 'chat-missed',
      summary: 'Release',
      status: 'waiting',
      kind: 'chat',
      unseenCompletion: true,
      origin: 'discord',
      readable: true,
      updatedAt: chat.updatedAt,
    },
    {
      key: 'chat-cron',
      summary: 'Release',
      status: 'waiting',
      kind: 'chat',
      unseenCompletion: true,
      origin: 'cron',
      repliedThere: true,
      readable: true,
      updatedAt: chat.updatedAt,
    },
  ]);
});

test("reads a linked item without an origin, as older instances send, and one it doesn't know as missing", () => {
  const item = {
    key: 'chat-1',
    summary: 'Release',
    status: 'waiting',
    updatedAt: chat.updatedAt,
  } as const;

  expect(LinkedItemsSchema.parse({ items: [item] }).items).toEqual([item]);
  expect(LinkedItemsSchema.parse({ items: [{ ...item, origin: 'smoke-signal' }] }).items).toEqual([
    item,
  ]);
});

test('an orchestrator carries its runs, each with the instance it lives on, its page there and its provider', () => {
  const studio = {
    key: 'chat-split-studio',
    title: 'Note from Studio',
    state: 'working' as const,
    instance: { url: 'https://studio.example.test', name: 'Studio', key: 'chat-there' },
    provider: 'openai',
  };

  const orchestrator: Ticket = {
    ...chat,
    key: 'chat-split',
    status: 'running',
    runsWaiting: [{ key: 'chat-here', summary: 'Note from this Mac', kind: 'question' }],
    runs: [studio],
  };

  const run: Ticket = {
    ...chat,
    key: 'chat-here',
    summary: 'Note from this Mac',
    provider: 'anthropic',
    runOf: { key: 'chat-split', summary: 'Split it', state: 'waiting' },
  };

  const dashboard = {
    tickets: [],
    chats: [orchestrator, run],
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    doneTodos: 0,
    capabilities: { chrome: false },
  };

  const self = { url: 'https://mac.example.test', name: 'Mac' };
  const sent = LinkedItemsSchema.parse(linkedItems(dashboard, self)).items;

  expect(sent.find((item) => item.key === 'chat-split')?.runs).toEqual([
    {
      key: 'chat-here',
      title: 'Note from this Mac',
      state: 'waiting',
      waiting: 'question',
      provider: 'anthropic',
      instance: { ...self, key: 'chat-here', path: '/chat/chat-here' },
    },
    studio,
  ]);
  expect(sent.find((item) => item.key === 'chat-here')?.runs).toBeUndefined();

  const newer = { ...sent[0], runs: [{ key: 'x', title: 'X', state: 'paused' }] };

  expect(LinkedItemsSchema.parse({ items: [newer] }).items[0]).toMatchObject({ key: newer.key });
  expect(LinkedItemsSchema.parse({ items: [newer] }).items[0]?.runs).toBeUndefined();
});

test('a run in a VM goes out as its split has it, though the VM’s own chat doesn’t say', async () => {
  const run: Ticket = {
    ...chat,
    key: 'chat-in-vm',
    vm: '/work/shop',
    runOf: { key: 'chat-split', summary: 'Split it' },
  };

  const dashboard = {
    tickets: [],
    chats: [{ ...chat, key: 'chat-split', status: 'running' as const }, run],
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    doneTodos: 0,
    capabilities: { chrome: false },
  };

  const stored = {
    key: 'chat-line',
    line: 'line',
    title: 'Shop part',
    state: 'handed-back' as const,
    instance: { url: '/in-vm/work/shop', name: 'shop VM', key: 'chat-in-vm' },
  };

  const inVms = await runsInVms(dashboard, async () => ({ runs: [stored] }));
  const self = { url: 'https://mac.example.test', name: 'Mac' };
  const [split] = linkedItems(dashboard, self, new Map(), inVms).items;

  expect(split?.runs).toMatchObject([{ key: 'chat-in-vm', state: 'handed-back' }]);
});

test('sends an idle orchestrator with runs on other instances as a split, and a working one as an item', () => {
  const elsewhere = {
    key: 'run-1',
    title: 'Note from Studio',
    state: 'handed-back' as const,
    instance: { url: 'https://studio.example.test', name: 'Studio', key: 'chat-studio' },
  };

  const idle = { ...chat, key: 'chat-idle', runs: [elsewhere] };
  const working = { ...chat, key: 'chat-working', status: 'running' as const, runs: [elsewhere] };
  const archived = { ...idle, key: 'chat-archived', archivedAt: '2026-01-02T00:00:00.000Z' };
  const alone = { ...chat, key: 'chat-alone' };

  const { items, splits } = linkedItems({
    tickets: [],
    chats: [idle, working, archived, alone],
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    doneTodos: 0,
    capabilities: { chrome: false },
  });

  expect(items.map((item) => item.key)).toEqual(['chat-working']);
  expect(splits?.map((item) => item.key)).toEqual(['chat-idle']);
  expect(splits?.[0]?.runs).toEqual([elsewhere]);
});

test('an unread answer goes with its id, and a read one with neither', () => {
  const answered = { ...chat, completion: { id: 'answer-1', at: chat.updatedAt } };

  const { items } = linkedItems({
    tickets: [],
    chats: [
      { ...answered, unseenCompletion: true },
      { ...answered, key: 'chat-2', question: 'Force push now?' },
    ],
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    doneTodos: 0,
    capabilities: { chrome: false },
  });

  expect(
    items.map(({ key, unseenCompletion, completion }) => [key, unseenCompletion, completion]),
  ).toEqual([
    ['chat-1', true, 'answer-1'],
    ['chat-2', undefined, undefined],
  ]);
});
