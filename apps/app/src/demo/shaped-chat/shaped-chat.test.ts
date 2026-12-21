import { expect, it } from 'bun:test';
import { join } from 'node:path';

import { fauxAssistantMessage, fauxText, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import type { EntryDraft } from '@earendil-works/pi-durable';
import { TOOL_CATALOG } from '@visor/shared/tools/tool-catalog';

import { settleChat } from '~/server/runtime/application.fixture';

import { openDemoApp } from '../heavy-chat/demo-app.fixture';
import { result } from '../long-chat';
import { generateChat } from './generate';
import { SHAPED_CHATS } from './scenarios';
import { seedShapedChats } from './seed';
import { chatShape, ChatShapeSchema } from './shape';

const NAMES = Object.keys(SHAPED_CHATS) as (keyof typeof SHAPED_CHATS)[];

const readChatShape = async (name: string) =>
  ChatShapeSchema.parse(await Bun.file(join(import.meta.dir, `${name}.shape.json`)).json());

it.each(NAMES)('tells %s the same way every time, in the shape it was given', async (name) => {
  const shape = await readChatShape(name);
  const chat = generateChat(shape, SHAPED_CHATS[name], 0);

  expect(chatShape(chat)).toEqual(shape);
  expect(generateChat(shape, SHAPED_CHATS[name], 0)).toEqual(chat);
});

it.each(NAMES)('answers each call in %s right after the reply that made it', async (name) => {
  let calls: string[] = [];
  const answered: boolean[] = [];

  for (const { model = [] } of generateChat(await readChatShape(name), SHAPED_CHATS[name], 0)) {
    for (const message of model) {
      if (message.role === 'assistant') {
        calls = message.content.flatMap((part) => (part.type === 'toolCall' ? [part.id] : []));
      } else if (message.role === 'toolResult') {
        answered.push(calls.includes(message.toolCallId));
      }
    }
  }

  expect(answered.length).toBeGreaterThan(100);
  expect(answered.filter((found) => !found)).toEqual([]);
});

const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value];

  if (Array.isArray(value)) return value.flatMap(strings);

  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, inner]) => [key, ...strings(inner)]);
  }

  return [];
};

const KIND_NAMES = new Set<string>([
  'entries',
  'kind',
  'blocks',
  'text',
  'picture',
  'thinking',
  'call',
  'arguments',
  'stop',
  'tool',
  'error',
  'patch',
  'user',
  'assistant',
  'result',
  'report',
  'compaction',
  'p',
  'h',
  'li',
  'code',
  'table',
  'pending',
  'length',
  'toolUse',
  'aborted',
  'deferred',
  ...Object.keys(TOOL_CATALOG),
  'other',
]);

it.each(NAMES)('keeps %s as numbers and kind names only', async (name) => {
  const raw: unknown = await Bun.file(join(import.meta.dir, `${name}.shape.json`)).json();

  expect(strings(raw).filter((text) => !KIND_NAMES.has(text))).toEqual([]);
});

it('measures markdown blocks, joining lines that continue a paragraph, item or table', () => {
  const text = [
    '## Plan for `north`',
    '',
    'First line',
    'second line.',
    '',
    '- one',
    '  - two `x`',
    'lazy',
    '',
    '| a | b |',
    '| --- | --- |',
    '',
    '```ts',
    'const a = 1;',
    '```',
  ].join('\n');

  const entries: EntryDraft[] = [
    { kind: 'durable.message', model: [{ role: 'user', content: text, timestamp: 1 }] },
  ];

  expect(chatShape(entries)).toEqual({
    entries: [
      {
        kind: 'user',
        blocks: [
          {
            text: [
              ['h', 2, 16, 1],
              ['p', 23, 0],
              ['li', 1, 3, 0],
              ['li', 2, 12, 1],
              ['table', 2, 2, 22],
              ['code', 1, 12],
            ],
          },
        ],
      },
    ],
  });
});

it('measures what the transcript shows of an export, by tool class, and leaves system entries out', () => {
  const entries: EntryDraft[] = [
    { kind: 'pi.system', model: [{ role: 'system', content: '', timestamp: 1 }] },
    {
      kind: 'durable.message',
      model: [{ role: 'user', content: 'Plant the beans.', timestamp: 2 }],
    },
    {
      kind: 'pi.assistant',
      model: [
        fauxAssistantMessage(
          [fauxText('On it.'), fauxToolCall('private_tool', { a: 1 }, { id: 'r' })],
          { stopReason: 'toolUse', timestamp: 3 },
        ),
      ],
    },
    {
      kind: 'pi.tool-result',
      model: [result('r', 'private_tool', [{ type: 'text', text: 'one\ntwo' }], 4)],
    },
    {
      kind: 'durable.agent-report',
      data: { name: 'Helper' },
      model: [{ role: 'user', content: 'Report\n\nDone.', timestamp: 5 }],
    },
  ];

  expect(chatShape(entries)).toEqual({
    entries: [
      { kind: 'user', blocks: [{ text: [['p', 16, 0]] }] },
      {
        kind: 'assistant',
        stop: 'toolUse',
        blocks: [{ text: [['p', 6, 0]] }, { call: 'other', arguments: 7 }],
      },
      { kind: 'result', tool: 'other', blocks: [{ text: [2, 6] }] },
      {
        kind: 'report',
        text: [
          ['p', 6, 0],
          ['p', 5, 0],
        ],
      },
    ],
  });
});

it('seeds both chats into the demo, where a live pass runs without a failed tool', async () => {
  const { app, repository } = await openDemoApp();
  const keys = await seedShapedChats(app, repository);

  for (const name of NAMES) {
    const key = keys[name] ?? '';
    const { messages, earlier } = await app.conversations.snapshot(key);

    expect(earlier).toBe(true);
    expect(messages.at(-1)?.text).toBe(SHAPED_CHATS[name].end);
  }

  const key = keys['long-ticket-chat'] ?? '';
  const before = await app.conversations.snapshot(key);

  await app.conversations.message(
    key,
    'Run the next pass on the chamber board.',
    'followUp',
    'pass',
  );
  await settleChat(app, key);

  const { messages } = await app.conversations.snapshot(key);

  const added = messages.slice(
    messages.findIndex(({ id }) => id === before.messages.at(-1)?.id) + 1,
  );

  expect(messages.at(-1)?.text).toStartWith('Live pass 1 is done.');
  expect(added.filter(({ error }) => error)).toEqual([]);
});
