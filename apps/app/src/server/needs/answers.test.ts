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
      toolName: 'suggest_replies',
      toolArguments: JSON.stringify({ replies: ['Ship it', ' Wait '] }),
    });

    const ask = message({
      toolName: 'ask_question',
      toolArguments: JSON.stringify({
        question: 'Which?',
        options: [{ label: 'A' }, { label: 'B' }],
      }),
    });

    expect(offeredAnswers([suggest])).toEqual(['Ship it', 'Wait']);
    expect(offeredAnswers([suggest, ask])).toEqual(['A', 'B']);
    expect(offeredAnswers([ask, message({ role: 'user', text: 'A' })])).toEqual([]);
    expect(offeredAnswers([message({ toolName: 'ask_question', toolArguments: '{' })])).toEqual([]);
    expect(offeredAnswers([{ ...suggest, error: true }])).toEqual([]);
  });

  test('offers no one-tap answer to a request to run a command', () => {
    const permission = message({
      toolName: 'ask_question',
      toolArguments: JSON.stringify({ question: 'Post it?', command: 'jira issue delete PROJ-1' }),
    });

    expect(offeredAnswers([permission])).toEqual([]);
  });
});
