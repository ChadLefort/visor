import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { TerminalChatSnapshot } from '@visor/shared/terminal-chat';
import { eventually } from '@visor/testing/eventually.fixture';

import { createTerminalChatService } from './service';

const menu = (question: string, options: readonly string[]) =>
  [
    `│ ${question}`,
    '',
    ...options.map((label, index) => `${index ? ' ' : '❯'} ${index + 1}. ${label}`),
    `  ${options.length + 1}. Type something.`,
    `  ${options.length + 2}. Chat about this`,
    'Enter to select · Tab/Arrow keys to navigate · Esc to cancel',
  ].join('\n');

test("shows a Claude Code question only its screen holds, and follows it as it's answered", async () => {
  const home = mkdtempSync(join(tmpdir(), 'visor-chat-'));
  let screen = menu('Lower the threshold?', ['Lower', 'Keep']);

  const service = createTerminalChatService({
    home: () => home,
    openFiles: async () => [],
    debounceMs: 5,
    pollMs: 20,
  });

  const snapshots: TerminalChatSnapshot[] = [];
  const asked = () => snapshots.at(-1)?.question?.questions[0]?.question;

  const stop = service.followPane(
    {
      paneKey: 'rex:session:block',
      program: 'claude',
      status: () => 'blocked',
      readScreen: () => screen,
    },
    (snapshot) => snapshots.push(snapshot),
  );

  try {
    await eventually(() => asked() === 'Lower the threshold?');

    // Mid-answer, a short pane scrolls the menu's top away and nothing on it reads as a question.
    screen = '↑ 2. Keep\n  3. Type something.\n❯ 4. Chat about this';

    await eventually(() => asked() === undefined);

    screen = menu('Which agents?', ['Claude Code', 'Pi']);

    await eventually(() => asked() === 'Which agents?');
  } finally {
    stop();
    rmSync(home, { recursive: true, force: true });
  }
});

test('says the transcript could not be read instead of going quiet', async () => {
  const service = createTerminalChatService({
    home: () => {
      throw new Error('The home folder went away.');
    },
    openFiles: async () => [],
  });

  const snapshots: TerminalChatSnapshot[] = [];

  const stop = service.followPane(
    { paneKey: 'rex:session:block', program: 'claude', status: () => 'working' },
    (snapshot) => snapshots.push(snapshot),
  );

  try {
    await eventually(() => snapshots.length > 0);

    expect(snapshots[0]).toMatchObject({
      harness: 'claude',
      status: 'working',
      error: "Couldn't read this agent's transcript.",
    });
  } finally {
    stop();
  }
});
