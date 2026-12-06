import { expect, test } from 'bun:test';

import type { RexRespond, RexStatus } from '@visor/shared/rex/rex';
import type {
  TerminalChatKeyStep,
  TerminalChatQuestion,
} from '@visor/shared/terminal/terminal-chat';
import type { LiveTool } from '@visor/shared/types';

import { writeKeySteps } from '~/server/terminals/key-steps';
import type { Pause } from '~/server/terminals/key-steps';

import type { RexPaneInfo } from './bridge';
import { readRexPrompt, respondToRexPane } from './respond';

const SESSION = 'session:00000000-0000-4000-8000-000000000001';
const BLOCK = 'block:00000000-0000-4000-8000-000000000002';

const QUESTION: TerminalChatQuestion = {
  id: 'q1',
  submitMode: 'tui-menu',
  questions: [
    {
      question: 'Choose one',
      options: [{ label: 'First' }, { label: 'Second' }, { label: 'Third' }],
    },
  ],
};

const tool = (command: string): LiveTool => ({
  id: `call-${command}`,
  name: 'Bash',
  arguments: JSON.stringify({ command }),
  output: '',
});

type Pane = {
  status: RexStatus;
  question?: TerminalChatQuestion;
  tools: LiveTool[];
  screen?: string;
};

const makePane = (patch: Partial<Pane> = {}) => {
  const pane: Pane = { status: 'blocked', tools: [], ...patch };
  const written: string[] = [];

  const info = (): RexPaneInfo => ({
    title: 'visor',
    program: 'agy',
    cwd: '/work/visor',
    status: pane.status,
  });

  const rex = {
    paneInfo: async () => info(),
    typeKeys: (
      _session: string,
      _block: string,
      steps: readonly TerminalChatKeyStep[],
      pause?: Pause,
    ) => writeKeySteps((data) => written.push(data), steps, pause),
    screen: async () => {
      if (pane.screen === undefined) throw new Error('No screen.');

      return { columns: 80, rows: 24, vt: pane.screen };
    },
  };

  const terminalChat = {
    peekPane: async () => ({
      harness: 'antigravity' as const,
      name: 'Antigravity',
      ...(pane.question ? { question: pane.question } : {}),
      tools: pane.tools,
    }),
  };

  const promptId = async () =>
    (await readRexPrompt(rex, terminalChat, SESSION, BLOCK, info())).promptId ?? '';

  const respond = (response: RexRespond) =>
    respondToRexPane(
      rex,
      terminalChat,
      { session: SESSION, block: BLOCK },
      response,
      async () => {},
    );

  return { pane, written, promptId, respond };
};

test('allows and denies the prompt the caller saw', async () => {
  const pane = makePane({ tools: [tool('ls')] });
  const promptId = await pane.promptId();

  expect(await pane.respond({ kind: 'allow', promptId })).toEqual({ ok: true });
  expect(await pane.respond({ kind: 'deny', promptId })).toEqual({ ok: true });
  expect(pane.written).toEqual(['\r', '\u001b']);
});

test('refuses an answer meant for an earlier prompt, writing nothing', async () => {
  const pane = makePane({ tools: [tool('ls')] });
  const seen = await pane.promptId();

  pane.pane.tools = [tool('rm -rf build')];

  expect(await pane.respond({ kind: 'allow', promptId: seen })).toEqual({ ok: false, stale: true });
  expect(pane.written).toEqual([]);
});

test('refuses once the pane is no longer blocked', async () => {
  const pane = makePane({ tools: [tool('ls')] });
  const promptId = await pane.promptId();

  pane.pane.status = 'working';

  expect(await pane.respond({ kind: 'allow', promptId })).toEqual({ ok: false, stale: true });
  expect(pane.written).toEqual([]);
});

test('binds an unparsed prompt to what the blocked screen shows', async () => {
  const pane = makePane({ screen: 'Run the migration? (y/n)' });
  const seen = await pane.promptId();

  pane.pane.screen = 'Delete the database? (y/n)';

  expect(await pane.respond({ kind: 'allow', promptId: seen })).toEqual({ ok: false, stale: true });

  const current = await pane.promptId();

  expect(await pane.respond({ kind: 'allow', promptId: current })).toEqual({ ok: true });
  expect(pane.written).toEqual(['\r']);
});

test('refuses when neither the transcript nor the screen can be read', async () => {
  const pane = makePane();

  expect(await pane.promptId()).toBe('');
  expect(await pane.respond({ kind: 'allow', promptId: '0123456789abcdef' })).toEqual({
    ok: false,
    stale: true,
  });
  expect(pane.written).toEqual([]);
});

test('ids differ between panes showing the same prompt', async () => {
  const pane = makePane({ tools: [tool('ls')] });
  const other = makePane({ tools: [tool('ls')] });

  const id = await readRexPrompt(
    { screen: async () => ({ columns: 1, rows: 1, vt: '' }) },
    {
      peekPane: async () => ({ harness: 'antigravity', name: 'Antigravity', tools: [tool('ls')] }),
    },
    SESSION,
    'block:00000000-0000-4000-8000-000000000009',
    { title: '', program: 'agy', status: 'blocked' },
  );

  expect(id.promptId).toMatch(/^[0-9a-f]{16}$/);
  expect(id.promptId).not.toBe(await pane.promptId());
  expect(await other.promptId()).toBe(await pane.promptId());
});

test('picks an option and types a custom reply for a menu question', async () => {
  const pick = makePane({ question: QUESTION });

  expect(await pick.respond({ kind: 'option', index: 1, promptId: await pick.promptId() })).toEqual(
    {
      ok: true,
    },
  );
  expect(pick.written).toEqual(['\u001b[B', '\r']);

  const custom = makePane({ question: QUESTION });

  expect(
    await custom.respond({
      kind: 'reply',
      text: 'Something else',
      promptId: await custom.promptId(),
    }),
  ).toEqual({ ok: true });
  expect(custom.written).toEqual([
    '\u001b[B',
    '\u001b[B',
    '\u001b[B',
    '\u001b[200~Something else\u001b[201~',
    '\r',
  ]);

  const outOfRange = makePane({ question: QUESTION });

  expect(
    await outOfRange.respond({ kind: 'option', index: 5, promptId: await outOfRange.promptId() }),
  ).toEqual({ ok: false, stale: true });
  expect(outOfRange.written).toEqual([]);
});

test('pastes a reply to an approval prompt and submits it', async () => {
  const pane = makePane({ tools: [tool('ls')] });

  expect(
    await pane.respond({ kind: 'reply', text: 'yes', promptId: await pane.promptId() }),
  ).toEqual({
    ok: true,
  });
  expect(pane.written).toEqual(['\u001b[200~yes\u001b[201~', '\r']);
});
