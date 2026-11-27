import { describe, expect, test } from 'bun:test';

import {
  chatHarnessForProgram,
  chatHarnessInfo,
  encodeQuestionAnswers,
  modelPickerCommand,
  modelSwitchCommand,
  resumePickerCommand,
  resumeSessionCommand,
  TerminalChatInterruptSchema,
  TerminalChatSessionIdSchema,
  TerminalChatSessionSchema,
  TerminalChatSnapshotSchema,
  TerminalChatStateSchema,
} from './terminal-chat';
import questionFixtures from './terminal-chat-questions.fixtures.json';
import { CHAT_HARNESS_IDS } from './terminals';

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
    ['opencode', 'opencode'],
    ['/opt/homebrew/bin/opencode', 'opencode'],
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
  test('uses ctrl-c only for codex and resolves every declared harness', () => {
    for (const harness of CHAT_HARNESS_IDS) {
      const info = chatHarnessInfo(harness);

      expect(info.id).toBe(harness);
      expect(info.name.length).toBeGreaterThan(0);
      expect(TerminalChatInterruptSchema.safeParse(info.interrupt).success).toBe(true);
      expect(info.interrupt).toBe(harness === 'codex' ? 'ctrl-c' : 'escape');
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
    expect(TerminalChatSnapshotSchema.safeParse({ ...snapshot, extra: true }).success).toBe(false);
  });
});

describe('slash commands and encodeQuestionAnswers', () => {
  test('formats model and resume commands per harness', () => {
    expect(modelPickerCommand('claude')).toBe('/model');
    expect(modelPickerCommand('opencode')).toBe('/models');
    expect(modelSwitchCommand(' gemini-4-neon-xhigh ')).toBe('/model gemini-4-neon-xhigh');
    expect(modelSwitchCommand('openai/gpt-5.4', 'pi')).toBe('/model openai/gpt-5.4');
    expect(modelSwitchCommand('openai/gpt-5.4', 'opencode')).toBeNull();
    expect(modelSwitchCommand('   ', 'claude')).toBeNull();
    expect(resumePickerCommand('claude')).toBe('/resume');
    expect(resumeSessionCommand('claude', ' sess-1 ')).toBe('/resume sess-1');
    expect(resumeSessionCommand('pi', 'sess-1')).toBeNull();
  });

  test.each(questionFixtures.cases)('shared fixture: $name', ({ question, answers, steps }) => {
    expect(
      encodeQuestionAnswers(
        question as Parameters<typeof encodeQuestionAnswers>[0],
        answers as Parameters<typeof encodeQuestionAnswers>[1],
      ),
    ).toEqual(steps as ReturnType<typeof encodeQuestionAnswers>);
  });
});
