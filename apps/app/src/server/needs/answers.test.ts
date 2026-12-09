import { describe, expect, test } from 'bun:test';

import type { Message } from '@visor/shared/chats/transcript';

import { createAnswerCache } from './answers';

const offeredAnswers = (messages: readonly Message[]) =>
  createAnswerCache(async () => messages)({ key: 'PROJ-1', updatedAt: '2026-01-01T00:00:00.000Z' });

describe('offered answers', () => {
  const message = (overrides: Record<string, unknown>) => ({
    id: String(Math.random()),
    role: 'tool' as const,
    text: '',
    ...overrides,
  });

  test('reads suggested replies and question options until the owner writes', async () => {
    const suggest = message({
      toolName: 'ask',
      toolArguments: JSON.stringify({
        waiting: false,
        options: ['Ship it', ' Wait '].map((label) => ({ label })),
      }),
    });

    const ask = message({
      toolName: 'ask',
      toolArguments: JSON.stringify({
        question: 'Which?',
        options: [{ label: 'A' }, { label: 'B' }],
      }),
    });

    const result = (toolCallId: string, overrides: Record<string, unknown> = {}) =>
      message({ toolName: 'ask', toolPhase: 'result', toolCallId, ...overrides });

    const offered = { ...suggest, toolPhase: 'call', toolCallId: 'offer' };

    expect(await offeredAnswers([offered, result('offer')])).toEqual(['Ship it', 'Wait']);
    expect(await offeredAnswers([offered, result('offer', { error: true })])).toEqual([]);
    expect(await offeredAnswers([suggest])).toEqual(['Ship it', 'Wait']);
    expect(await offeredAnswers([suggest, ask])).toEqual(['A', 'B']);
    expect(await offeredAnswers([ask, message({ role: 'user', text: 'A' })])).toEqual([]);
    expect(
      await offeredAnswers([ask, message({ role: 'user', text: 'Done.', source: 'agent' })]),
    ).toEqual(['A', 'B']);
    expect(await offeredAnswers([message({ toolName: 'ask', toolArguments: '{' })])).toEqual([]);
    expect(await offeredAnswers([{ ...suggest, error: true }])).toEqual([]);
  });

  test('offers no one-tap answer to a request to run a command', async () => {
    const permission = message({
      toolName: 'ask',
      toolArguments: JSON.stringify({ question: 'Post it?', command: 'jira issue delete PROJ-1' }),
    });

    expect(await offeredAnswers([permission])).toEqual([]);
  });
});
