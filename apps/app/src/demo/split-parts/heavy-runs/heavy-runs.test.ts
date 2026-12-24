import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';

import { playedChatShell, sealedOverrides } from '~/demo/sealed';

import { E2E_RUN, LOAD_RUN, playHeavyRuns } from './heavy-runs';

const WIDEST = 33;

let root = '';

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'heavy-runs-'));
});

afterAll(() => rm(root, { recursive: true, force: true }));

const outputOf = async (command: string) => {
  const quick = [E2E_RUN, LOAD_RUN].map((run) => ({ ...run, seconds: 1.6 }));

  const { chatShell } = sealedOverrides({
    root,
    home: root,
    database: join(root, 'state.sqlite'),
    playCommand: playHeavyRuns(quick),
  });

  const heard: string[] = [];

  await chatShell?.(root).exec(
    command,
    {
      onOutput: (text) => {
        heard.push(text);
      },
    },
    BACKGROUND_CONTEXT,
  );

  return { heard, lines: heard.join('').trimEnd().split('\n') };
};

test.each([
  [E2E_RUN.command, 'Running 640 tests using 8 workers', '  640 passed (38.0m)', 20],
  [LOAD_RUN.command, 'running (0m01s), 00667/10000 VUs', '  vus_max...........: 10000', 15],
])('%s prints line by line, in lines a narrow chat holds', async (command, first, last, least) => {
  const { heard, lines } = await outputOf(command);

  expect(heard.length).toBeGreaterThanOrEqual(least);
  expect(lines.find(Boolean)).toBe(first);
  expect(lines.at(-1)).toBe(last);
  expect(lines.filter((line) => line.length > WIDEST)).toEqual([]);
});

test('a sealed demo runs nothing but what it plays', async () => {
  expect((await outputOf(`${E2E_RUN.command}; echo more`)).lines).toEqual([
    'This demo runs no commands on this Mac.',
  ]);
});

test('an open demo still runs what no story plays', async () => {
  const heard: string[] = [];
  const shell = playedChatShell(() => undefined)(root);

  const onOutput = (text: string) => {
    heard.push(text);
  };

  await shell.exec('echo chamber', { onOutput }, BACKGROUND_CONTEXT);

  expect(heard.join('')).toBe('chamber\n');
});
