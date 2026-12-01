import { describe, expect, test } from 'bun:test';

import {
  chatHarnessForProgram,
  chatHarnessInfo,
  encodeQuestionAnswers,
  modelPickerCommand,
  modelSwitchCommand,
  resumePickerCommand,
  resumeSessionCommand,
  TerminalChatSessionIdSchema,
  TerminalChatSessionSchema,
  TerminalChatSnapshotSchema,
  TerminalChatStateSchema,
  terminalMenu,
} from './terminal-chat';
import commandFixtures from './terminal-chat-commands.fixtures.json';
import questionFixtures from './terminal-chat-questions.fixtures.json';
import { TerminalChatInterruptSchema } from './terminal-harness';
import { CHAT_HARNESS_IDS, ChatHarnessSchema } from './terminals';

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
      label: 'Fix tests',
      updatedAt: '2026-11-26T00:00:00.000Z',
    });

    const snapshot = TerminalChatSnapshotSchema.parse({
      harness: 'claude',
      mark: 'claude-code',
      name: 'Claude Code',
      interrupt: 'escape',
      status: 'working',
      sessionId: 'session-1',
      agentId: null,
      agents: [{ id: 'agent-1', name: 'Explore', state: 'running' }],
      model: 'claude-sonnet-4-5',
      messages: [{ id: 'm1', role: 'user', text: 'hello' }],
      queued: [{ id: 'queued-1', text: 'and the docs', images: 0 }],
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
  test.each(commandFixtures.cases)(
    'shared fixture: $harness commands for "$modelId"',
    ({ harness, modelId, sessionId, ...expected }) => {
      const id = ChatHarnessSchema.parse(harness);

      expect({
        modelPicker: modelPickerCommand(id),
        modelSwitch: modelSwitchCommand(modelId, id),
        resumePicker: resumePickerCommand(id),
        resume: resumeSessionCommand(id, sessionId),
      }).toEqual(expected);
    },
  );

  test.each(questionFixtures.cases)('shared fixture: $name', ({ question, answers, steps }) => {
    expect(
      encodeQuestionAnswers(
        question as Parameters<typeof encodeQuestionAnswers>[0],
        answers as Parameters<typeof encodeQuestionAnswers>[1],
      ),
    ).toEqual(steps as ReturnType<typeof encodeQuestionAnswers>);
  });
});

describe('terminalMenu', () => {
  test("leads with Visor's /thinking only where the agent takes a level and has none of its own", () => {
    expect(terminalMenu('claude')[0]).toEqual(
      expect.objectContaining({ typed: '/thinking', thinking: true }),
    );
    expect(terminalMenu('claude')).toContainEqual(
      expect.objectContaining({ name: 'effort', typed: '/effort' }),
    );
    expect(terminalMenu('pi').filter(({ name }) => name === 'thinking')).toEqual([
      expect.not.objectContaining({ thinking: true }),
    ]);
    expect(terminalMenu('antigravity')).toEqual([]);
    expect(terminalMenu(null)).toEqual([]);
  });
});
