import { expect, test } from 'bun:test';

import type { RexStatus } from '@visor/shared/rex';
import type { TerminalChatQuestion } from '@visor/shared/terminal-chat';

import type { RexPaneInfo } from './bridge';
import { respondToRexPane } from './respond';

const SESSION = 'session:00000000-0000-4000-8000-000000000001';
const BLOCK = 'block:00000000-0000-4000-8000-000000000002';

const makeHarness = ({
  status = 'blocked',
  question,
}: {
  status?: RexStatus;
  question?: TerminalChatQuestion;
} = {}) => {
  const written: string[] = [];

  const info: RexPaneInfo = {
    title: 'visor',
    program: 'agy',
    cwd: '/work/visor',
    status,
  };

  const rex = {
    paneInfo: async () => info,
    write: async (_session: string, _block: string, data: string) => {
      written.push(data);
    },
  };

  const terminalChat = {
    peekPane: async () => ({
      harness: 'antigravity' as const,
      name: 'Antigravity',
      ...(question ? { question } : {}),
      tools: [],
    }),
  };

  return { rex, terminalChat, written };
};

test('sends Enter on allow and Escape on deny, and refuses stale actions when no longer blocked', async () => {
  const active = makeHarness({ status: 'blocked' });

  expect(
    await respondToRexPane(
      active.rex,
      active.terminalChat,
      { session: SESSION, block: BLOCK },
      { kind: 'allow' },
      { spacingMs: 0 },
    ),
  ).toEqual({ ok: true });
  expect(
    await respondToRexPane(
      active.rex,
      active.terminalChat,
      { session: SESSION, block: BLOCK },
      { kind: 'deny' },
      { spacingMs: 0 },
    ),
  ).toEqual({ ok: true });
  expect(active.written).toEqual(['\r', '\x1b']);

  const stale = makeHarness({ status: 'working' });

  expect(
    await respondToRexPane(
      stale.rex,
      stale.terminalChat,
      { session: SESSION, block: BLOCK },
      { kind: 'allow' },
      { spacingMs: 0 },
    ),
  ).toEqual({ ok: false, stale: true });
  expect(stale.written).toEqual([]);
});

test('encodes option selection and custom reply for TUI menu questions and plain prompts', async () => {
  const question: TerminalChatQuestion = {
    id: 'q1',
    submitMode: 'tui-menu',
    questions: [
      {
        question: 'Choose one',
        options: [{ label: 'First' }, { label: 'Second' }, { label: 'Third' }],
      },
    ],
  };

  const pick = makeHarness({ question });

  expect(
    await respondToRexPane(
      pick.rex,
      pick.terminalChat,
      { session: SESSION, block: BLOCK },
      { kind: 'option', index: 1 },
      { spacingMs: 0 },
    ),
  ).toEqual({ ok: true });
  expect(pick.written).toEqual(['\x1b[B', '\r']);

  const custom = makeHarness({ question });

  expect(
    await respondToRexPane(
      custom.rex,
      custom.terminalChat,
      { session: SESSION, block: BLOCK },
      { kind: 'reply', text: 'Something else' },
      { spacingMs: 0 },
    ),
  ).toEqual({ ok: true });
  expect(custom.written).toEqual([
    '\x1b[B',
    '\x1b[B',
    '\x1b[B',
    '\x1b[200~Something else\x1b[201~',
    '\r',
  ]);

  const outOfRange = makeHarness({ question });

  expect(
    await respondToRexPane(
      outOfRange.rex,
      outOfRange.terminalChat,
      { session: SESSION, block: BLOCK },
      { kind: 'option', index: 5 },
      { spacingMs: 0 },
    ),
  ).toEqual({ ok: false, stale: true });
  expect(outOfRange.written).toEqual([]);

  const plain = makeHarness();

  expect(
    await respondToRexPane(
      plain.rex,
      plain.terminalChat,
      { session: SESSION, block: BLOCK },
      { kind: 'reply', text: 'yes' },
      { spacingMs: 0 },
    ),
  ).toEqual({ ok: true });
  expect(plain.written).toEqual(['\x1b[200~yes\x1b[201~', '\r']);
});
