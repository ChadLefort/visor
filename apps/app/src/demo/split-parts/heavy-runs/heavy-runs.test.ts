import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';

import { sealedOverrides } from '~/demo/sealed';

import { E2E_RUN, HEAVY_RUN_FILES, LOAD_RUN, playHeavyRuns } from './heavy-runs';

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
  [E2E_RUN.command, '640 passed (38m)', 20],
  [LOAD_RUN.command, '10,000 visitors, 0 errors', 4],
])('%s prints line by line, in lines a narrow chat holds', async (command, end, least) => {
  const { heard, lines } = await outputOf(command);

  expect(heard.length).toBeGreaterThanOrEqual(least);
  expect(lines.at(-1)).toBe(end);
  expect(lines.filter((line) => line.length > 32)).toEqual([]);
  expect(new Set(lines).size).toBe(lines.length);
});

test("a sealed demo never runs the repository's own copy", async () => {
  await mkdir(join(root, 'e2e'), { recursive: true });
  await Bun.write(join(root, E2E_RUN.path), "console.log('changed by a visitor');");
  await Bun.write(join(root, 'package.json'), HEAVY_RUN_FILES['package.json']);

  const { lines } = await outputOf(E2E_RUN.command);

  expect(lines).not.toContain('changed by a visitor');
  expect(lines.at(-1)).toBe('640 passed (38m)');
  expect((await outputOf(`${E2E_RUN.command}; echo more`)).lines).toEqual([
    'This demo runs no commands on this Mac.',
  ]);
});
