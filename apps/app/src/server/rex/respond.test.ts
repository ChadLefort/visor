import { expect, test } from 'bun:test';

import type { LiveTool } from '@visor/shared/chats/transcript';
import type { RexRespond, RexStatus } from '@visor/shared/rex/rex';
import type { TerminalChatQuestion } from '@visor/shared/terminal/terminal-chat';

import { claudeAdapter } from '~/server/terminal-chat/adapters/claude';
import { readPrompt } from '~/server/terminal-chat/prompt';
import { createTerminalChatService } from '~/server/terminal-chat/service';
import type { TerminalChatService } from '~/server/terminal-chat/service';

import type { RexBridge, RexPaneInfo } from './bridge';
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
  claude?: boolean;
};

const makePane = (patch: Partial<Pane> = {}) => {
  const pane: Pane = { status: 'blocked', tools: [], ...patch };
  const written: string[] = [];

  const info = (): RexPaneInfo => ({
    title: 'visor',
    program: pane.claude ? 'claude' : 'agy',
    cwd: '/work/visor',
    status: pane.status,
  });

  const screen = async () => {
    if (pane.screen === undefined) throw new Error('No screen.');

    return { columns: 80, rows: 24, vt: pane.screen };
  };

  const rex: Pick<RexBridge, 'paneInfo' | 'withPane' | 'screen'> = {
    paneInfo: async () => info(),
    withPane: (_session, _block, use) =>
      use({
        write: async (data) => written.push(data),
        program: async () => info().program,
        screen,
      }),
    screen,
  };

  const terminalChat: Pick<TerminalChatService, 'peekPrompt' | 'typeMessage'> = {
    peekPrompt: async ({ paneKey, readScreen }) => {
      const { question, tools, claude } = pane;

      return {
        harness: claude ? 'claude' : 'antigravity',
        name: 'Agent',
        tools,
        ...(await readPrompt(
          paneKey,
          { question, tools },
          claude ? claudeAdapter : {},
          readScreen,
        )),
      };
    },
    typeMessage: createTerminalChatService({ pause: async () => {} }).typeMessage,
  };

  const promptId = async () =>
    (await readRexPrompt(rex, terminalChat, SESSION, BLOCK, info()))?.promptId ?? '';

  const respond = (response: RexRespond) =>
    respondToRexPane(rex, terminalChat, { session: SESSION, block: BLOCK }, response);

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
  const idOf = async (paneKey: string) =>
    (await readPrompt(paneKey, { tools: [tool('ls')] }, {}, () => '')).promptId;

  expect(await idOf('rex:s:1')).toMatch(/^[0-9a-f]{16}$/);
  expect(await idOf('rex:s:1')).toBe(await idOf('rex:s:1'));
  expect(await idOf('rex:s:1')).not.toBe(await idOf('rex:s:2'));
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

const RULE = '─'.repeat(40);

const claudeAsks = (command: string) =>
  [
    RULE,
    ' Bash command',
    ` ${command}`,
    '',
    ' ❯ 1. No',
    '   2. Yes',
    '',
    ' enter to confirm · esc to cancel',
  ].join('\n');

test("allows what Claude Code's screen asks by moving to its yes", async () => {
  const pane = makePane({ claude: true, tools: [tool('REPL')], screen: claudeAsks('ls') });

  expect(await pane.respond({ kind: 'allow', promptId: await pane.promptId() })).toEqual({
    ok: true,
  });
  expect(pane.written).toEqual(['\u001b[B', '\r']);
});

test("refuses to allow Claude Code's next command when the call around both is the same", async () => {
  const pane = makePane({ claude: true, tools: [tool('REPL')], screen: claudeAsks('ls') });
  const seen = await pane.promptId();

  pane.pane.screen = claudeAsks('rm -rf build');

  expect(await pane.respond({ kind: 'allow', promptId: seen })).toEqual({ ok: false, stale: true });
  expect(pane.written).toEqual([]);
});

test("presses nothing in Claude Code when its screen shows no yes it can find, or a reply can't go", async () => {
  const unread = makePane({ claude: true, tools: [tool('ls')], screen: 'Loading…' });

  expect(await unread.respond({ kind: 'allow', promptId: await unread.promptId() })).toEqual({
    ok: false,
    stale: true,
  });
  expect(unread.written).toEqual([]);

  const asking = makePane({ claude: true, tools: [], screen: claudeAsks('ls') });

  await expect(
    asking.respond({ kind: 'reply', text: 'Wait', promptId: await asking.promptId() }),
  ).rejects.toThrow('The agent is asking something in its terminal.');
  expect(asking.written).toEqual([]);
});
