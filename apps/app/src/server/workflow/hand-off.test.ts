import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';

import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const BRIEF = 'Find why the checkout test is flaky.';

type Transcript = { messages: { role: string; content: unknown }[] };

const said = (message: Transcript['messages'][number] | undefined) => {
  const content = message?.content;

  if (typeof content === 'string') return content;

  return Array.isArray(content)
    ? content
        .flatMap((block: { type?: string; text?: string }) =>
          block.type === 'text' && block.text ? [block.text] : [],
        )
        .join('\n')
    : '';
};

const openApp = async (calls: Record<string, Parameters<typeof fauxToolCall>[1]>) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-hand-off-'));
  const { options, faux } = createFixtureModels();
  const results: string[] = [];

  faux.setResponses(
    Array.from({ length: 20 }, () => (transcript: Transcript) => {
      const last = transcript.messages.at(-1);

      if (last?.role === 'toolResult') {
        results.push(said(last));

        return fauxAssistantMessage('Done.');
      }

      const input = calls[said(last)];

      return input
        ? fauxAssistantMessage(fauxToolCall('hand_off', input, { id: 'call-hand-off' }), {
            stopReason: 'toolUse',
          })
        : fauxAssistantMessage('Noted.');
    }),
  );

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
    modelOptions: options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return { app, results };
};

test('a rerun of a hand-off finds the chat it started instead of starting a second', async () => {
  const { app, results } = await openApp({
    'Split it off.': { action: 'chat', prompt: BRIEF },
    'Split it off again.': { action: 'chat', prompt: BRIEF },
  });

  const chat = await app.chats.createChat({ content: 'Hello.', mode: 'folder' }, FIXTURE_OWNER);

  await settleChat(app, chat.key);

  for (const [index, text] of ['Split it off.', 'Split it off again.'].entries()) {
    await app.conversations.message(chat.key, text, 'followUp', `split-${index}`);
    await settleChat(app, chat.key);
  }

  const started = ((await app.dashboard()).chats ?? []).filter(({ summary }) => summary === BRIEF);

  expect(started).toHaveLength(1);
  expect(results).toHaveLength(2);
  expect(results[1]).toBe(results[0]);
  expect(results[0]).toContain(`Started the chat "${BRIEF}" (${started[0]?.key})`);
});

test.each([
  [{ action: 'subagent', prompt: BRIEF }, 'Give the subagent a `role`.'],
  [
    { action: 'subagent', role: 'investigator', prompt: BRIEF, workspace: 'worktree' },
    'Leave out `workspace` for a subagent.',
  ],
  [
    { action: 'chat', prompt: BRIEF, role: 'reviewer', background: true },
    'Leave out `role`, `background` for a chat.',
  ],
])('a hand-off with arguments its action lacks hears which: %o', async (input, refusal) => {
  const { app, results } = await openApp({ 'Hand it off.': input });

  const chat = await app.chats.createChat(
    { content: 'Hand it off.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  await settleChat(app, chat.key);

  expect(results).toEqual([expect.stringContaining(refusal)]);
  expect((await app.dashboard()).chats ?? []).toHaveLength(1);
});
