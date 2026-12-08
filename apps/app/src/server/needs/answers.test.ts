import { describe, expect, test } from 'bun:test';

import { offeredAnswers } from './answers';

describe('offered answers', () => {
  const message = (overrides: Record<string, unknown>) => ({
    id: String(Math.random()),
    role: 'tool' as const,
    text: '',
    ...overrides,
  });

  test('reads suggested replies and question options until the owner writes', () => {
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

    expect(offeredAnswers([offered, result('offer')])).toEqual(['Ship it', 'Wait']);
    expect(offeredAnswers([offered, result('offer', { error: true })])).toEqual([]);
    expect(offeredAnswers([suggest])).toEqual(['Ship it', 'Wait']);
    expect(offeredAnswers([suggest, ask])).toEqual(['A', 'B']);
    expect(offeredAnswers([ask, message({ role: 'user', text: 'A' })])).toEqual([]);
    expect(
      offeredAnswers([ask, message({ role: 'user', text: 'Done.', source: 'agent' })]),
    ).toEqual(['A', 'B']);
    expect(offeredAnswers([message({ toolName: 'ask', toolArguments: '{' })])).toEqual([]);
    expect(offeredAnswers([{ ...suggest, error: true }])).toEqual([]);
  });

  test('offers no one-tap answer to a request to run a command', () => {
    const permission = message({
      toolName: 'ask',
      toolArguments: JSON.stringify({ question: 'Post it?', command: 'jira issue delete PROJ-1' }),
    });

    expect(offeredAnswers([permission])).toEqual([]);
  });
});
