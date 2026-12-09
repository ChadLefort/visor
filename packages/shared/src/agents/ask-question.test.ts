import { expect, it } from 'bun:test';

import type { Message } from '../chats/transcript';
import { openQuestion } from './ask-question';

it('keeps the last question open until the owner replies', () => {
  const asked: Message = {
    id: 'ask',
    role: 'tool',
    text: 'Asked the owner.',
    toolCallId: 'call-1',
    toolName: 'ask',
    toolPhase: 'result',
    toolArguments: JSON.stringify({
      question: 'Which database?',
      options: [{ label: 'SQLite', description: 'Local file' }, { label: 'Postgres' }],
    }),
  };

  expect(openQuestion([{ id: 'u', role: 'user', text: 'Start' }, asked])).toEqual({
    id: 'ask',
    question: 'Which database?',
    options: [{ label: 'SQLite', description: 'Local file' }, { label: 'Postgres' }],
  });
  expect(openQuestion([asked, { id: 'reply', role: 'user', text: 'SQLite' }])).toBeUndefined();
  expect(openQuestion([{ ...asked, error: true }])).toBeUndefined();
});
