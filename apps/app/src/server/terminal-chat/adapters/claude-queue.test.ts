import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { claudeAdapter } from './claude';

const jsonl = (...entries: object[]) =>
  `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`;

const AT = '2026-12-22T08:52:21.161Z';

const log = (operation: string, content?: string, fields: object = {}) => ({
  type: 'queue-operation',
  operation,
  ...(content === undefined ? {} : { content }),
  timestamp: AT,
  ...fields,
});

const queue = (content?: string) => log('enqueue', content);

const asked = (uuid: string, content: unknown) => ({
  uuid,
  type: 'user',
  message: { role: 'user', content },
});

const parsed = (...entries: object[]) =>
  claudeAdapter.parse(jsonl(asked('u1', 'Check the build'), ...entries), 60);

const waiting = (...entries: object[]) =>
  parsed(...entries).queue?.waiting.map(({ prompt }) => prompt.text);

test('a queued message waits until the log says it was taken', () => {
  expect(waiting(queue('Also deploy'), queue('And tell me when'))).toEqual([
    'Also deploy',
    'And tell me when',
  ]);
  expect(
    waiting(
      queue('Also deploy'),
      queue('And tell me when'),
      log('remove', 'And tell me when', { reason: 'delivered_to_agent' }),
    ),
  ).toEqual(['Also deploy']);
});

test("a dequeue never names its message, so it's gone once its text lands", () => {
  const queued = [queue('Also deploy'), queue('And tell me when'), log('dequeue')];

  expect(waiting(...queued)).toEqual(['Also deploy', 'And tell me when']);
  expect(waiting(...queued, asked('u2', 'Also deploy'))).toEqual(['And tell me when']);
  expect(waiting(...queued, asked('u2', 'Also deploy\nAnd tell me when'))).toEqual([]);
  expect(waiting(queue('echo hi'), asked('u2', '<bash-input>echo hi</bash-input>'))).toEqual([]);
});

test('a queued picture waits as one, without its mark, until it lands', () => {
  const picture = queue('[Image #1] What colour is this?');

  expect(parsed(picture).queue?.waiting[0]?.prompt).toMatchObject({
    text: 'What colour is this?',
    images: 1,
  });
  expect(
    waiting(picture, asked('u2', [{ type: 'text', text: '[Image #1] What colour is this?' }])),
  ).toEqual([]);
});

test("leaves out Claude Code's own events and commands, which it queues beside the owner's messages", () => {
  expect(
    waiting(
      queue('<task-notification>Done.</task-notification>'),
      queue('<event kind="repl-eval"></event>'),
      queue(),
    ),
  ).toEqual([]);
});

test('says which messages went back to the input box, until the owner sends again', () => {
  const back = [queue('Also deploy'), log('popAll', 'Also deploy')];

  const handedBack = (...entries: object[]) =>
    parsed(...entries).queue?.waiting.map(({ prompt }) => [prompt.text, prompt.handedBack]);

  expect(handedBack(...back)).toEqual([['Also deploy', true]]);
  expect(handedBack(...back, queue('Also deploy, please'))).toEqual([
    ['Also deploy, please', undefined],
  ]);
  expect(handedBack(...back, asked('u2', 'Never mind'))).toEqual([]);
});

test("drops what waited in a Claude Code that is gone, which its log doesn't say", async () => {
  const home = await mkdtemp(join(tmpdir(), 'visor-claude-queue-'));
  const sessions = join(home, '.claude', 'sessions');

  const waitingIn = async (startedAt: string) => {
    await writeFile(
      join(sessions, '4242.json'),
      JSON.stringify({ pid: 4242, sessionId: 's1', startedAt: Date.parse(startedAt) }),
    );

    const enriched = await claudeAdapter.enrich?.(parsed(queue('Also deploy')), {
      sessionId: 's1',
      raw: '',
      env: { HOME: home },
      limit: 60,
      pid: 4242,
    });

    return enriched?.queue?.waiting.map(({ prompt }) => prompt.text);
  };

  try {
    await mkdir(sessions, { recursive: true });

    expect(await waitingIn('2026-12-22T08:00:00.000Z')).toEqual(['Also deploy']);
    expect(await waitingIn('2026-12-22T09:00:00.000Z')).toEqual([]);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
