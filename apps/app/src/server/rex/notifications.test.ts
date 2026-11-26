import { expect, test } from 'bun:test';

import type { PushNotice } from '@visor/shared/push';
import type { RexSessions, RexStatus } from '@visor/shared/rex';
import { eventually } from '@visor/testing/eventually.fixture';

import type { RexPaneInfo, RexStatusListener } from './bridge';
import { buildRexBlockedNotice, createRexBlockedNotifier } from './notifications';

const SESSION = 'session:00000000-0000-4000-8000-000000000001';
const BLOCK = 'block:00000000-0000-4000-8000-000000000002';

const baseInfo = (patch: Partial<RexPaneInfo> = {}): RexPaneInfo => ({
  title: 'visor',
  program: 'agy',
  cwd: '/Users/chad/development/visor',
  pid: 4242,
  status: 'blocked',
  ...patch,
});

test('formats a 2-option and 3-option single-choice question with direct action categories', () => {
  const two = buildRexBlockedNotice({
    session: SESSION,
    block: BLOCK,
    info: baseInfo(),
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
  });

  const three = buildRexBlockedNotice({
    session: SESSION,
    block: BLOCK,
    info: baseInfo({ program: 'claude' }),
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
            options: [{ label: 'Baritone' }, { label: 'HAL' }, { label: 'Sentinel' }],
          },
        ],
      },
    },
  });

  expect(three.category).toBe('VISOR_REX_QUESTION_3');
  expect(three.body).toBe('Pick a voice\n1. Baritone\n2. HAL\n3. Sentinel');
});

test('falls back to reply-only for 4+ options and omits inline actions for multi-select questions', () => {
  const four = buildRexBlockedNotice({
    session: SESSION,
    block: BLOCK,
    info: baseInfo(),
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
            options: [{ label: 'mac-m1' }, { label: 'mac-m3' }],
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
    category: 'VISOR_REX_APPROVAL',
  });
});

test('notifies once per transition into blocked, skips seeded/viewed/transient blips, and cleans up', async () => {
  const announced: PushNotice[] = [];
  let listener: RexStatusListener | undefined;
  let currentStatus: RexStatus = 'working';
  let viewing = false;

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
            panes: [
              {
                id: BLOCK,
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

  const notifier = createRexBlockedNotifier({
    rex: {
      hasSocket: () => true,
      sessions: async () => sessions,
      watch: (next) => {
        listener = next;

        return () => {
          listener = undefined;
        };
      },
      paneInfo: async () => baseInfo({ status: currentStatus }),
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
    announce: (notice) => announced.push(notice),
    isViewing: () => viewing,
    debounceMs: 25,
    reconnectMs: 1_000,
  });

  notifier.start();
  await eventually(() => listener !== undefined);

  // Already blocked on startup: duplicate blocked event must not fire.
  currentStatus = 'blocked';
  listener!.status(BLOCK, 'blocked', SESSION);
  await Bun.sleep(45);
  expect(announced).toHaveLength(0);

  // Leaving blocked and bouncing back briefly (< debounce) must not fire.
  currentStatus = 'working';
  listener!.status(BLOCK, 'working', SESSION);
  currentStatus = 'blocked';
  listener!.status(BLOCK, 'blocked', SESSION);
  currentStatus = 'working';
  listener!.status(BLOCK, 'working', SESSION);
  await Bun.sleep(45);
  expect(announced).toHaveLength(0);

  // Suppressed while actively viewing that pane.
  viewing = true;
  currentStatus = 'blocked';
  listener!.status(BLOCK, 'blocked', SESSION);
  await Bun.sleep(45);
  expect(announced).toHaveLength(0);

  // Real transition while not viewing notifies once.
  viewing = false;
  currentStatus = 'working';
  listener!.status(BLOCK, 'working', SESSION);
  currentStatus = 'blocked';
  listener!.status(BLOCK, 'blocked', SESSION);
  await eventually(() => announced.length === 1);
  expect(announced[0]?.body).toBe('$ git push');
  expect(announced[0]?.category).toBe('VISOR_REX_APPROVAL');

  notifier.close();
  expect(listener).toBeUndefined();
});
