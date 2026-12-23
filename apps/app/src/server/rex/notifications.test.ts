import { expect, test } from 'bun:test';

import type { PushNotice } from '@visor/shared/notifications/push';
import { rexPaneKey } from '@visor/shared/rex/rex';
import type { RexSessions, RexStatus } from '@visor/shared/rex/rex';
import { eventually } from '@visor/testing/eventually.fixture';

import { readPrompt } from '~/server/terminal-chat/prompt';
import type { BlockedPrompt } from '~/server/terminal-chat/prompt';
import type { TerminalChatPeek, TerminalChatService } from '~/server/terminal-chat/service';

import { createAgentPanes } from './agent-panes';
import type { RexPaneInfo, RexStatusListener } from './bridge';
import { createRexNotifier } from './notifications';

const SESSION = 'session:00000000-0000-4000-8000-000000000001';
const BLOCK = 'block:00000000-0000-4000-8000-000000000002';
const MASCOT_BLOCK = 'block:00000000-0000-4000-8000-000000000003';
const PATH = `/rex/${encodeURIComponent(SESSION)}/${encodeURIComponent(BLOCK)}`;
const PROMPT_ID = expect.stringMatching(/^[0-9a-f]{16}$/);

const baseInfo = (patch: Partial<RexPaneInfo> = {}): RexPaneInfo => ({
  title: 'visor',
  program: 'agy',
  cwd: '/work/visor',
  pid: 4242,
  status: 'blocked',
  ...patch,
});

const peeking = (
  peek: TerminalChatPeek | undefined,
  onScreen: Pick<BlockedPrompt, 'approval'> = {},
): Pick<TerminalChatService, 'peekPane' | 'peekPrompt'> => ({
  peekPane: async () => peek,
  peekPrompt: async ({ paneKey, readScreen }) =>
    peek && {
      ...peek,
      ...(await readPrompt(paneKey, peek, { screenApproval: () => onScreen.approval }, readScreen)),
      ...(onScreen.approval ? {} : { allow: [] }),
    },
});

const noticeFor = async (
  status: 'blocked' | 'done',
  info: Partial<RexPaneInfo>,
  peek?: TerminalChatPeek,
  onScreen?: Pick<BlockedPrompt, 'approval'>,
) => {
  let listener: RexStatusListener | undefined;
  let current: RexStatus = 'working';
  const announced: PushNotice[] = [];

  const notifier = createRexNotifier({
    rex: {
      hasSocket: () => true,
      watchSocket: () => () => {},
      sessions: async () => ({ available: true, sessions: [], keys: {}, popups: [] }),
      watch: (next) => {
        listener = next;

        return () => {};
      },
      paneInfo: async () => baseInfo({ ...info, status: current }),
      screen: async () => ({ columns: 80, rows: 24, vt: '' }),
    },
    terminalChat: peeking(peek, onScreen),
    announce: async (notice) => {
      announced.push(notice);
    },
    isViewing: () => false,
    agents: createAgentPanes(),
  });

  notifier.start();

  const watching = await eventually(() => listener);

  watching.status(BLOCK, 'working', SESSION);
  current = status;
  watching.status(BLOCK, status, SESSION);

  const notice = await eventually(() => announced[0]);

  notifier.close();

  return notice;
};

const asking = (text: string, labels: string[], multiSelect?: boolean): TerminalChatPeek => ({
  harness: 'antigravity',
  name: 'Antigravity',
  tools: [],
  question: {
    id: 'q1',
    submitMode: 'tui-menu',
    questions: [
      {
        question: text,
        ...(multiSelect ? { multiSelect } : {}),
        options: labels.map((label) => ({ label })),
      },
    ],
  },
});

test('formats a 2-option and 3-option single-choice question with direct action categories', async () => {
  const [two, three] = await Promise.all([
    noticeFor('blocked', {}, asking('Deploy now?', ['Yes, deploy', 'Wait'])),
    noticeFor('blocked', {}, asking('Pick a voice', ['Baritone', 'HAL', 'Mascot'])),
  ]);

  expect(two).toEqual({
    title: 'Antigravity has a question · visor',
    body: 'Deploy now?\n1. Yes, deploy\n2. Wait',
    path: PATH,
    tag: `rex:${BLOCK}`,
    category: 'VISOR_REX_QUESTION_2',
    promptId: PROMPT_ID,
  });
  expect(three.category).toBe('VISOR_REX_QUESTION_3');
  expect(three.body).toBe('Pick a voice\n1. Baritone\n2. HAL\n3. Mascot');
});

test('falls back to reply-only for 4+ options and omits inline actions for multi-select questions', async () => {
  const [four, multi] = await Promise.all([
    noticeFor('blocked', {}, asking('Pick one', ['A', 'B', 'C', 'D'])),
    noticeFor('blocked', {}, asking('Select targets', ['target-a', 'target-b'], true)),
  ]);

  expect(four.category).toBe('VISOR_REX_QUESTION');
  expect(multi.category).toBeUndefined();
});

test('formats tool approvals with command or path preview and generic blocked panes cleanly', async () => {
  const [bash, generic] = await Promise.all([
    noticeFor(
      'blocked',
      {},
      {
        harness: 'antigravity',
        name: 'Antigravity',
        tools: [
          {
            id: 't1',
            name: 'bash',
            arguments: JSON.stringify({ command: 'bun run test:swift\n--verbose' }),
            output: '',
          },
        ],
      },
    ),
    noticeFor('blocked', { program: 'sudo', title: 'Deploy script', cwd: undefined }),
  ]);

  expect(bash).toEqual({
    title: 'Antigravity needs approval · visor',
    body: '$ bun run test:swift --verbose',
    path: PATH,
    tag: `rex:${BLOCK}`,
    category: 'VISOR_REX_APPROVAL',
    promptId: PROMPT_ID,
  });
  expect(generic).toEqual({
    title: 'sudo needs input',
    body: 'Deploy script',
    path: PATH,
    tag: `rex:${BLOCK}`,
  });
});

test("says what the agent's screen asks to approve, with Allow only where a choice says yes", async () => {
  const peek: TerminalChatPeek = { harness: 'claude', name: 'Claude', tools: [] };
  const approval = { name: 'Bash command', detail: 'touch one.txt' };

  const [allowed, unanswerable] = await Promise.all([
    noticeFor('blocked', {}, peek, {
      approval: { ...approval, allow: [{ kind: 'key', key: 'enter' }] },
    }),
    noticeFor('blocked', {}, peek, { approval }),
  ]);

  expect(allowed).toEqual({
    title: 'Claude needs approval · visor',
    body: 'Bash command\ntouch one.txt',
    path: PATH,
    tag: `rex:${BLOCK}`,
    category: 'VISOR_REX_APPROVAL',
    promptId: PROMPT_ID,
  });
  expect(unanswerable.body).toBe('Bash command\ntouch one.txt');
  expect(unanswerable.category).toBeUndefined();
});

test("names what a pane Visor can't read waits for, in its program's own words", async () => {
  const notice = async (info: Partial<RexPaneInfo>) => {
    const { title, body } = await noticeFor('blocked', {
      program: 'claude',
      title: 'Deploy script',
      ...info,
    });

    return { title, body };
  };

  expect(
    await Promise.all([
      notice({ kind: 'permission', msg: 'Trust this directory?' }),
      notice({ kind: 'question', msg: 'Which branch?' }),
      notice({ kind: 'auth' }),
      notice({ title: '' }),
    ]),
  ).toEqual([
    { title: 'claude needs approval · visor', body: 'Trust this directory?' },
    { title: 'claude has a question · visor', body: 'Which branch?' },
    { title: 'claude needs you to sign in · visor', body: 'Deploy script' },
    { title: 'claude needs input · visor', body: 'Waiting for approval or input in Rex' },
  ]);
});

test("says how a pane finished in its program's words, when it gave some", async () => {
  const body = async (info: Partial<RexPaneInfo>) => (await noticeFor('done', info)).body;

  expect(await Promise.all([body({ msg: 'Shipped 3 commits' }), body({ title: '' })])).toEqual([
    'Shipped 3 commits',
    'Finished and waiting in Rex',
  ]);
});

test('notifies once per transition into blocked, skips seeded/viewed/transient blips, and cleans up', async () => {
  const announced: PushNotice[] = [];
  let listener: RexStatusListener | undefined;
  const paneStatuses = new Map<string, RexStatus>([[BLOCK, 'blocked']]);
  let viewing = false;
  let viewingChecks = 0;

  const sessions: RexSessions = {
    available: true,
    sessions: [
      {
        id: SESSION,
        label: 'work',
        active: 'window:1',
        windows: [
          {
            id: 'window:1',
            label: 'main',
            focused: BLOCK,
            zoomed: null,
            layout: { pane: BLOCK },
            panes: [
              {
                id: BLOCK,
                paneKey: rexPaneKey(SESSION, BLOCK),
                label: 'agy',
                program: 'agy',
                chatHarness: 'antigravity',
                status: 'blocked',
                rect: [0, 0, 1, 1],
                floating: false,
              },
            ],
          },
        ],
      },
    ],
    keys: {},
    popups: [],
  };

  const notifier = createRexNotifier({
    rex: {
      hasSocket: () => true,
      watchSocket: () => () => {},
      sessions: async () => sessions,
      watch: (next) => {
        listener = next;

        return () => {
          listener = undefined;
        };
      },
      paneInfo: async (_session, block) =>
        baseInfo({ status: paneStatuses.get(block) ?? 'blocked' }),
      screen: async () => ({ columns: 80, rows: 24, vt: '' }),
    },
    terminalChat: peeking({
      harness: 'antigravity',
      name: 'Antigravity',
      tools: [
        {
          id: 't1',
          name: 'bash',
          arguments: JSON.stringify({ command: 'git push' }),
          output: '',
        },
      ],
    }),
    announce: async (notice) => {
      announced.push(notice);
    },
    isViewing: (target) => {
      if (target === rexPaneKey(SESSION, BLOCK)) {
        viewingChecks += 1;

        return viewing;
      }

      return false;
    },
    agents: createAgentPanes(),
  });

  const flushThroughMascot = async () => {
    const before = announced.length;

    paneStatuses.set(MASCOT_BLOCK, 'working');
    listener!.status(MASCOT_BLOCK, 'working', SESSION);
    paneStatuses.set(MASCOT_BLOCK, 'blocked');
    listener!.status(MASCOT_BLOCK, 'blocked', SESSION);
    await eventually(() => announced.length > before);
  };

  notifier.start();
  await eventually(() => listener !== undefined);

  paneStatuses.set(BLOCK, 'blocked');
  listener!.status(BLOCK, 'blocked', SESSION);
  await flushThroughMascot();
  expect(announced.filter((notice) => notice.tag === `rex:${BLOCK}`)).toHaveLength(0);

  paneStatuses.set(BLOCK, 'working');
  listener!.status(BLOCK, 'working', SESSION);
  paneStatuses.set(BLOCK, 'blocked');
  listener!.status(BLOCK, 'blocked', SESSION);
  paneStatuses.set(BLOCK, 'working');
  listener!.status(BLOCK, 'working', SESSION);
  await flushThroughMascot();
  expect(announced.filter((notice) => notice.tag === `rex:${BLOCK}`)).toHaveLength(0);

  viewing = true;
  paneStatuses.set(BLOCK, 'blocked');
  listener!.status(BLOCK, 'blocked', SESSION);
  await eventually(() => viewingChecks > 0);
  await flushThroughMascot();
  expect(announced.filter((notice) => notice.tag === `rex:${BLOCK}`)).toHaveLength(0);

  viewing = false;
  paneStatuses.set(BLOCK, 'working');
  listener!.status(BLOCK, 'working', SESSION);
  paneStatuses.set(BLOCK, 'blocked');
  listener!.status(BLOCK, 'blocked', SESSION);
  await eventually(() => announced.some((notice) => notice.tag === `rex:${BLOCK}`));

  const blockNotice = announced.find((notice) => notice.tag === `rex:${BLOCK}`);

  expect(blockNotice?.body).toBe('$ git push');
  expect(blockNotice?.category).toBe('VISOR_REX_APPROVAL');
  expect(blockNotice?.promptId).toMatch(/^[0-9a-f]{16}$/);

  notifier.close();
  expect(listener).toBeUndefined();
});

test('waits for Rex to open its socket instead of retrying on a timer', async () => {
  let socketOpen = false;
  let appeared: (() => void) | undefined;
  let socketWatchStopped = false;
  let watched = 0;

  const notifier = createRexNotifier({
    rex: {
      hasSocket: () => socketOpen,
      watchSocket: (next) => {
        appeared = next;

        return () => {
          socketWatchStopped = true;
        };
      },
      sessions: async () => ({ available: true, sessions: [], keys: {}, popups: [] }),
      watch: () => {
        watched += 1;

        return () => {};
      },
      paneInfo: async () => baseInfo(),
      screen: async () => ({ columns: 80, rows: 24, vt: '' }),
    },
    terminalChat: peeking(undefined),
    announce: async () => {},
    isViewing: () => false,
    agents: createAgentPanes(),
  });

  notifier.start();
  expect(watched).toBe(0);

  socketOpen = true;
  appeared?.();
  await eventually(() => watched === 1);

  notifier.close();
  expect(socketWatchStopped).toBe(true);
});

test('names the agent and directory when a terminal agent finishes', async () => {
  expect(
    await noticeFor('done', { title: 'claude' }, { harness: 'claude', name: 'Claude', tools: [] }),
  ).toEqual({
    title: 'Claude is done · visor',
    body: 'claude',
    path: PATH,
    tag: `rex:${BLOCK}`,
  });
});

test('announces a finished turn once, unless the pane is open or it never worked', async () => {
  let listener: RexStatusListener | undefined;
  let viewing = false;
  const statuses = new Map<string, RexStatus>([[BLOCK, 'done']]);
  const announced: PushNotice[] = [];

  const notifier = createRexNotifier({
    rex: {
      hasSocket: () => true,
      watchSocket: () => () => {},
      sessions: async () => ({ available: true, sessions: [], keys: {}, popups: [] }),
      watch: (next) => {
        listener = next;

        return () => {
          listener = undefined;
        };
      },
      paneInfo: async (_session, block) => baseInfo({ status: statuses.get(block) ?? 'idle' }),
      screen: async () => ({ columns: 80, rows: 24, vt: '' }),
    },
    terminalChat: peeking({ harness: 'claude', name: 'Claude', tools: [] }),
    announce: async (notice) => {
      announced.push(notice);
    },
    isViewing: (target) => viewing && target === rexPaneKey(SESSION, BLOCK),
    agents: createAgentPanes(),
  });

  const move = (block: string, status: RexStatus) => {
    statuses.set(block, status);
    listener!.status(block, status, SESSION);
  };

  const flush = async () => {
    const before = announced.length;

    move(MASCOT_BLOCK, 'working');
    move(MASCOT_BLOCK, 'done');
    await eventually(() => announced.length > before);
  };

  const finished = () => announced.filter((notice) => notice.tag === `rex:${BLOCK}`);

  notifier.start();
  await eventually(() => listener !== undefined);

  move(BLOCK, 'idle');
  move(BLOCK, 'done');
  await flush();
  expect(finished()).toHaveLength(0);

  viewing = true;
  move(BLOCK, 'working');
  move(BLOCK, 'done');
  await flush();
  expect(finished()).toHaveLength(0);

  viewing = false;
  move(BLOCK, 'working');
  move(BLOCK, 'done');
  move(BLOCK, 'working');
  await flush();
  expect(finished()).toHaveLength(0);

  move(BLOCK, 'done');
  await eventually(() => finished().length === 1);
  expect(finished()[0]?.title).toBe('Claude is done · visor');

  notifier.close();
});

test('keeps an agent working or waiting in a pane on the Live Activity, leaving out other programs, and holds it while Rex is away', async () => {
  let listener: RexStatusListener | undefined;

  const statuses = new Map<string, RexStatus>([
    [BLOCK, 'working'],
    [MASCOT_BLOCK, 'working'],
  ]);

  const programs = new Map([
    [BLOCK, 'claude'],
    [MASCOT_BLOCK, 'bun'],
  ]);

  const pane = (id: string, program: string) => ({
    id,
    paneKey: rexPaneKey(SESSION, id),
    label: program,
    program,
    chatHarness: program === 'claude' ? ('claude' as const) : null,
    status: statuses.get(id) ?? 'idle',
    rect: [0, 0, 1, 1] as [number, number, number, number],
    floating: false,
  });

  const agents = createAgentPanes();

  const notifier = createRexNotifier({
    rex: {
      hasSocket: () => true,
      watchSocket: () => () => {},
      sessions: async () => ({
        available: true,
        sessions: [
          {
            id: SESSION,
            label: 'work',
            active: 'window:1',
            windows: [
              {
                id: 'window:1',
                label: 'main',
                focused: BLOCK,
                zoomed: null,
                layout: {
                  split: {
                    direction: 'horizontal',
                    ratio: 0.5,
                    before: { pane: BLOCK },
                    after: { pane: MASCOT_BLOCK },
                  },
                },
                panes: [pane(BLOCK, 'claude'), pane(MASCOT_BLOCK, 'bun')],
              },
            ],
          },
        ],
        keys: {},
        popups: [],
      }),
      watch: (next) => {
        listener = next;

        return () => {
          listener = undefined;
        };
      },
      paneInfo: async (_session, block) =>
        baseInfo({ program: programs.get(block) ?? 'zsh', status: statuses.get(block) ?? 'idle' }),
      screen: async () => ({ columns: 80, rows: 24, vt: '' }),
    },
    terminalChat: peeking(undefined),
    announce: async () => {},
    isViewing: () => false,
    agents,
  });

  expect(agents.list()).toBeUndefined();

  notifier.start();
  await eventually(() => listener !== undefined && agents.list()?.length === 1);
  expect(agents.list()?.[0]).toMatchObject({ key: rexPaneKey(SESSION, BLOCK), status: 'running' });

  statuses.set(BLOCK, 'blocked');
  listener!.status(BLOCK, 'blocked', SESSION);
  await eventually(() => agents.list()?.[0]?.status === 'blocked');
  expect(agents.list()).toHaveLength(1);

  listener!.ended();
  expect(agents.list()).toHaveLength(1);
  notifier.close();
});
