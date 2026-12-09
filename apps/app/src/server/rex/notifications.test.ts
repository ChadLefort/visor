import { expect, test } from 'bun:test';

import type { PushNotice } from '@visor/shared/notifications/push';
import { rexPaneKey } from '@visor/shared/rex/rex';
import type { RexSessions, RexStatus } from '@visor/shared/rex/rex';
import { eventually } from '@visor/testing/eventually.fixture';

import { createAgentPanes } from './agent-panes';
import type { RexPaneInfo, RexStatusListener } from './bridge';
import { buildRexBlockedNotice, buildRexDoneNotice, createRexNotifier } from './notifications';

const SESSION = 'session:00000000-0000-4000-8000-000000000001';
const BLOCK = 'block:00000000-0000-4000-8000-000000000002';
const MASCOT_BLOCK = 'block:00000000-0000-4000-8000-000000000003';
const PROMPT_ID = '0123456789abcdef';

const baseInfo = (patch: Partial<RexPaneInfo> = {}): RexPaneInfo => ({
  title: 'visor',
  program: 'agy',
  cwd: '/work/visor',
  pid: 4242,
  status: 'blocked',
  ...patch,
});

test('formats a 2-option and 3-option single-choice question with direct action categories', () => {
  const two = buildRexBlockedNotice({
    session: SESSION,
    block: BLOCK,
    info: baseInfo(),
    promptId: PROMPT_ID,
    peek: {
      harness: 'antigravity',
      name: 'Antigravity',
      tools: [],
      question: {
        id: 'q1',
        submitMode: 'tui-menu',
        questions: [
          {
            question: 'Deploy now?',
            options: [{ label: 'Yes, deploy' }, { label: 'Wait' }],
          },
        ],
      },
    },
  });

  expect(two).toEqual({
    title: 'Antigravity has a question · visor',
    body: 'Deploy now?\n1. Yes, deploy\n2. Wait',
    path: `/rex/${encodeURIComponent(SESSION)}/${encodeURIComponent(BLOCK)}`,
    tag: `rex:${BLOCK}`,
    category: 'VISOR_REX_QUESTION_2',
    promptId: PROMPT_ID,
  });

  const three = buildRexBlockedNotice({
    session: SESSION,
    block: BLOCK,
    info: baseInfo({ program: 'claude' }),
    promptId: PROMPT_ID,
    peek: {
      harness: 'claude',
      name: 'Claude',
      tools: [],
      question: {
        id: 'q2',
        submitMode: 'tui-menu',
        questions: [
          {
            question: 'Pick a voice',
            options: [{ label: 'Baritone' }, { label: 'HAL' }, { label: 'Mascot' }],
          },
        ],
      },
    },
  });

  expect(three.category).toBe('VISOR_REX_QUESTION_3');
  expect(three.body).toBe('Pick a voice\n1. Baritone\n2. HAL\n3. Mascot');
});

test('falls back to reply-only for 4+ options and omits inline actions for multi-select questions', () => {
  const four = buildRexBlockedNotice({
    session: SESSION,
    block: BLOCK,
    info: baseInfo(),
    promptId: PROMPT_ID,
    peek: {
      harness: 'antigravity',
      name: 'Antigravity',
      tools: [],
      question: {
        id: 'q3',
        submitMode: 'tui-menu',
        questions: [
          {
            question: 'Pick one',
            options: [{ label: 'A' }, { label: 'B' }, { label: 'C' }, { label: 'D' }],
          },
        ],
      },
    },
  });

  expect(four.category).toBe('VISOR_REX_QUESTION');

  const multi = buildRexBlockedNotice({
    session: SESSION,
    block: BLOCK,
    info: baseInfo(),
    promptId: PROMPT_ID,
    peek: {
      harness: 'antigravity',
      name: 'Antigravity',
      tools: [],
      question: {
        id: 'q4',
        submitMode: 'tui-menu',
        questions: [
          {
            question: 'Select targets',
            multiSelect: true,
            options: [{ label: 'target-a' }, { label: 'target-b' }],
          },
        ],
      },
    },
  });

  expect(multi.category).toBeUndefined();
});

test('formats tool approvals with command or path preview and generic blocked panes cleanly', () => {
  const bash = buildRexBlockedNotice({
    session: SESSION,
    block: BLOCK,
    info: baseInfo(),
    promptId: PROMPT_ID,
    peek: {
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
  });

  expect(bash).toEqual({
    title: 'Antigravity needs approval · visor',
    body: '$ bun run test:swift --verbose',
    path: `/rex/${encodeURIComponent(SESSION)}/${encodeURIComponent(BLOCK)}`,
    tag: `rex:${BLOCK}`,
    category: 'VISOR_REX_APPROVAL',
    promptId: PROMPT_ID,
  });

  const generic = buildRexBlockedNotice({
    session: SESSION,
    block: BLOCK,
    info: baseInfo({ program: 'sudo', title: 'Deploy script', cwd: undefined }),
  });

  expect(generic).toEqual({
    title: 'sudo needs input',
    body: 'Deploy script',
    path: `/rex/${encodeURIComponent(SESSION)}/${encodeURIComponent(BLOCK)}`,
    tag: `rex:${BLOCK}`,
  });
});

test("names what a pane Visor can't read waits for, in its program's own words", () => {
  const notice = (info: Partial<RexPaneInfo>) => {
    const { title, body } = buildRexBlockedNotice({
      session: SESSION,
      block: BLOCK,
      info: baseInfo({ program: 'claude', title: 'Deploy script', ...info }),
    });

    return { title, body };
  };

  expect(notice({ kind: 'permission', msg: 'Trust this directory?' })).toEqual({
    title: 'claude needs approval · visor',
    body: 'Trust this directory?',
  });
  expect(notice({ kind: 'question', msg: 'Which branch?' })).toEqual({
    title: 'claude has a question · visor',
    body: 'Which branch?',
  });
  expect(notice({ kind: 'auth' })).toEqual({
    title: 'claude needs you to sign in · visor',
    body: 'Deploy script',
  });
  expect(notice({ title: '' })).toEqual({
    title: 'claude needs input · visor',
    body: 'Waiting for approval or input in Rex',
  });
});

test("says how a pane finished in its program's words, when it gave some", () => {
  const body = (info: Partial<RexPaneInfo>) =>
    buildRexDoneNotice({
      session: SESSION,
      block: BLOCK,
      info: baseInfo({ status: 'done', ...info }),
    }).body;

  expect(body({ msg: 'Shipped 3 commits' })).toBe('Shipped 3 commits');
  expect(body({ title: '' })).toBe('Finished and waiting in Rex');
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
    terminalChat: {
      peekPane: async () => ({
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
    },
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
    terminalChat: { peekPane: async () => undefined },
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

test('names the agent and directory when a terminal agent finishes', () => {
  expect(
    buildRexDoneNotice({
      session: SESSION,
      block: BLOCK,
      info: baseInfo({ status: 'done', title: 'claude' }),
      peek: { harness: 'claude', name: 'Claude', tools: [] },
    }),
  ).toEqual({
    title: 'Claude is done · visor',
    body: 'claude',
    path: `/rex/${encodeURIComponent(SESSION)}/${encodeURIComponent(BLOCK)}`,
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
    terminalChat: { peekPane: async () => ({ harness: 'claude', name: 'Claude', tools: [] }) },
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
    terminalChat: { peekPane: async () => undefined },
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
