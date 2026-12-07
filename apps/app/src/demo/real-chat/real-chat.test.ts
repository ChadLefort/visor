import { expect, it } from 'bun:test';
import { join } from 'node:path';

import { fauxAssistantMessage, fauxText, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';

import { settleChat } from '~/server/runtime/application.fixture';

import { openDemoApp } from '../heavy-chat/demo-app.fixture';
import { livePassDone } from '../heavy-chat/live-pass';
import { REAL_CHAT_END } from './export-format';
import { seedRealChat } from './seed';

const ENTRIES = [
  {
    kind: 'durable.message',
    model: [{ role: 'user', content: 'Fix the board.\n\n## Stage: research', timestamp: 1 }],
  },
  {
    kind: 'pi.assistant',
    model: [
      fauxAssistantMessage(
        [fauxText('Reading it.'), fauxToolCall('read', { path: 'a.ts' }, { id: 'r' })],
        {
          stopReason: 'toolUse',
          timestamp: 2,
        },
      ),
    ],
  },
  {
    kind: 'pi.tool-result',
    model: [
      {
        role: 'toolResult',
        toolCallId: 'r',
        toolName: 'read',
        content: [{ type: 'text', text: 'export const a = 1;' }],
        isError: false,
        timestamp: 3,
      },
    ],
  },
  {
    kind: 'durable.agent-report',
    data: { name: 'Reviewer' },
    model: [{ role: 'user', content: 'Report\n\nNothing to fix.', timestamp: 4 }],
  },
];

it('serves an exported chat as it was and streams a live pass into it', async () => {
  const { app, repository, root } = await openDemoApp();

  await Bun.write(
    join(root, 'export/chat.json'),
    JSON.stringify({ name: 'board', entries: ENTRIES }),
  );

  const key = await seedRealChat(app, repository, join(root, 'export'));
  const { messages } = await app.conversations.snapshot(key);

  expect(
    messages.slice(-6).map(({ role, text, toolName, agent }) => [role, toolName ?? agent, text]),
  ).toEqual([
    ['user', undefined, 'Fix the board.\n\n## Stage: research'],
    ['assistant', undefined, 'Reading it.'],
    ['tool', 'read', ''],
    ['tool', 'read', JSON.stringify([{ type: 'text', text: 'export const a = 1;' }])],
    ['user', 'Reviewer', 'Nothing to fix.'],
    ['assistant', undefined, REAL_CHAT_END],
  ]);

  await app.conversations.message(
    key,
    'Run the next pass on the chamber board.',
    'followUp',
    'pass',
  );
  await settleChat(app, key);

  const after = await app.conversations.snapshot(key);

  expect(after.messages.at(-1)?.text).toStartWith(livePassDone(1));
  expect(after.messages.filter(({ error }) => error)).toEqual([]);
});

it('refuses an export that is not one', async () => {
  const { app, repository, root } = await openDemoApp();

  await Bun.write(join(root, 'export/chat.json'), JSON.stringify({ name: '../x', entries: [] }));
  await expect(seedRealChat(app, repository, join(root, 'export'))).rejects.toThrow();
});
