import { describe, expect, test } from 'bun:test';

import {
  chatHarnessForProgram,
  chatHarnessInfo,
  encodeQuestionAnswers,
  modelSwitchCommand,
  TERMINAL_CHAT_EVENTS,
  TERMINAL_CHAT_HARNESSES,
  TerminalChatHarnessSchema,
  TerminalChatInterruptSchema,
  TerminalChatSessionIdSchema,
  TerminalChatSessionSchema,
  TerminalChatSnapshotSchema,
  TerminalChatStateSchema,
} from './terminal-chat';

describe('chatHarnessForProgram', () => {
  test.each([
    ['claude', 'claude'],
    ['/usr/local/bin/claude', 'claude'],
    ['CLAUDE', 'claude'],
    ['pi', 'pi'],
    ['/opt/homebrew/bin/pi', 'pi'],
    ['codex', 'codex'],
    ['agy', 'antigravity'],
    ['antigravity', 'antigravity'],
    ['/opt/bin/AGY', 'antigravity'],
    ['-zsh', null],
    ['zsh', null],
    ['gemini', null],
    ['node', null],
    ['', null],
  ] as const)('maps %p to %p', (program, expected) => {
    expect(chatHarnessForProgram(program)).toBe(expected);
  });
});

describe('chatHarnessInfo', () => {
  test('reads name and mark from AGENT_CLIS and sets interrupt per harness', () => {
    expect(chatHarnessInfo('claude')).toEqual({
      id: 'claude',
      name: 'Claude Code',
      mark: 'claude-code',
      interrupt: 'escape',
    });
    expect(chatHarnessInfo('pi')).toEqual({
      id: 'pi',
      name: 'Pi',
      mark: 'pi',
      interrupt: 'escape',
    });
    expect(chatHarnessInfo('codex')).toEqual({
      id: 'codex',
      name: 'Codex',
      mark: 'openai',
      interrupt: 'ctrl-c',
    });
    expect(chatHarnessInfo('antigravity')).toEqual({
      id: 'antigravity',
      name: 'Antigravity',
      mark: 'antigravity',
      interrupt: 'escape',
    });
  });

  test('covers every declared harness', () => {
    for (const harness of TERMINAL_CHAT_HARNESSES) {
      expect(TerminalChatHarnessSchema.safeParse(harness).success).toBe(true);
      expect(
        TerminalChatInterruptSchema.safeParse(chatHarnessInfo(harness).interrupt).success,
      ).toBe(true);
    }
  });
});

describe('schemas', () => {
  test('validates opaque session ids and rejects traversal or invalid characters', () => {
    expect(
      TerminalChatSessionIdSchema.safeParse('550e8400-e29b-41d4-a716-446655440000').success,
    ).toBe(true);
    expect(TerminalChatSessionIdSchema.safeParse('rollout_2026.01.01-abc').success).toBe(true);
    expect(TerminalChatSessionIdSchema.safeParse('../../etc/passwd').success).toBe(false);
    expect(TerminalChatSessionIdSchema.safeParse('..').success).toBe(false);
    expect(TerminalChatSessionIdSchema.safeParse('.').success).toBe(false);
    expect(TerminalChatSessionIdSchema.safeParse('a/b').success).toBe(false);
    expect(TerminalChatSessionIdSchema.safeParse('').success).toBe(false);
    expect(TerminalChatSessionIdSchema.safeParse('a'.repeat(129)).success).toBe(false);
  });

  test('validates snapshots strictly', () => {
    const candidate = TerminalChatSessionSchema.parse({
      id: 'session-1',
      title: 'Fix tests',
      updatedAt: '2026-11-26T00:00:00.000Z',
      active: true,
    });

    const snapshot = TerminalChatSnapshotSchema.parse({
      harness: 'claude',
      mark: 'claude-code',
      name: 'Claude Code',
      interrupt: 'escape',
      status: 'working',
      sessionId: 'session-1',
      model: 'claude-sonnet-4-5',
      thinking: 'Checking files',
      messages: [{ id: 'm1', role: 'user', text: 'hello' }],
      tools: [{ id: 't1', name: 'read', arguments: '{"path":"a.ts"}', output: '' }],
      hasEarlier: false,
      candidates: [candidate],
      state: TerminalChatStateSchema.parse('ready'),
      revision: 1,
    });

    expect(snapshot.harness).toBe('claude');
    expect(TERMINAL_CHAT_EVENTS.snapshot).toBe('chat_snapshot');
    expect(TerminalChatSnapshotSchema.safeParse({ ...snapshot, extra: true }).success).toBe(false);
  });
});

describe('modelSwitchCommand and encodeQuestionAnswers', () => {
  test('formats /model slash command', () => {
    expect(modelSwitchCommand(' gemini-4-neon-xhigh ')).toBe('/model gemini-4-neon-xhigh');
  });

  test('encodes single-select, custom Other, multi-select, and prompt answers', () => {
    expect(
      encodeQuestionAnswers(
        {
          id: 'q1',
          submitMode: 'tui-menu',
          questions: [{ question: 'Pick one', options: [{ label: 'A' }, { label: 'B' }] }],
        },
        [{ selectedIndices: [1] }],
      ),
    ).toEqual([
      { kind: 'raw', data: '\x1b[B' },
      { kind: 'raw', data: '\r' },
    ]);

    expect(
      encodeQuestionAnswers(
        {
          id: 'q2',
          submitMode: 'tui-menu',
          questions: [{ question: 'Pick one', options: [{ label: 'A' }, { label: 'B' }] }],
        },
        [{ selectedIndices: [], customText: 'Custom choice' }],
      ),
    ).toEqual([
      { kind: 'raw', data: '\x1b[B' },
      { kind: 'raw', data: '\x1b[B' },
      { kind: 'paste', text: 'Custom choice' },
      { kind: 'raw', data: '\r' },
    ]);

    expect(
      encodeQuestionAnswers(
        {
          id: 'q3',
          submitMode: 'tui-menu',
          questions: [
            {
              question: 'Pick many',
              multiSelect: true,
              options: [{ label: 'A' }, { label: 'B' }, { label: 'C' }],
            },
          ],
        },
        [{ selectedIndices: [2, 0] }],
      ),
    ).toEqual([
      { kind: 'raw', data: ' ' },
      { kind: 'raw', data: '\x1b[B' },
      { kind: 'raw', data: '\x1b[B' },
      { kind: 'raw', data: ' ' },
      { kind: 'raw', data: '\x1b[B' },
      { kind: 'raw', data: '\x1b[B' },
      { kind: 'raw', data: '\r' },
    ]);

    expect(
      encodeQuestionAnswers(
        {
          id: 'q4',
          submitMode: 'prompt',
          questions: [{ question: 'Pick one', options: [{ label: 'Ship it' }] }],
        },
        [{ selectedIndices: [0] }],
      ),
    ).toEqual([
      { kind: 'paste', text: 'Ship it' },
      { kind: 'raw', data: '\r' },
    ]);
  });
});
