import { expect, it } from 'bun:test';

import type { Message } from '../chats/transcript';
import { suggestedReplies } from './suggested-replies';

it('offers only the latest turn’s suggested replies, until anyone sends a message', () => {
  const offer = (id: string, replies: string[]): Message => ({
    id,
    role: 'tool',
    text: 'Shown under your answer.',
    toolCallId: id,
    toolName: 'ask',
    toolPhase: 'result',
    toolArguments: JSON.stringify({ waiting: false, options: replies.map((label) => ({ label })) }),
  });

  const earlier = offer('first', ['Keep it small', 'Refactor it']);
  const latest = offer('second', ['Ship it', ' Add tests first ']);
  const reply: Message = { id: 'reply', role: 'user', text: 'Keep it small' };
  const answer: Message = { id: 'answer', role: 'assistant', text: 'Done.' };

  expect(suggestedReplies([earlier, reply, answer, latest, answer])).toEqual({
    id: 'second',
    replies: ['Ship it', 'Add tests first'],
  });
  expect(suggestedReplies([earlier, reply, answer])).toBeUndefined();
  expect(
    suggestedReplies([latest, { id: 'report', role: 'user', text: 'Done.', source: 'agent' }]),
  ).toBeUndefined();
  expect(suggestedReplies([earlier, { ...latest, error: true }])).toEqual({
    id: 'first',
    replies: ['Keep it small', 'Refactor it'],
  });
  expect(
    suggestedReplies([
      {
        ...latest,
        toolArguments: JSON.stringify({
          question: ' Ship now? ',
          waiting: false,
          options: ['Ship it', 'Wait'].map((label) => ({ label })),
        }),
      },
    ]),
  ).toEqual({ id: 'second', question: 'Ship now?', replies: ['Ship it', 'Wait'] });
});

it('reads an offer from its call when the result comes as a message of its own', () => {
  const call: Message = {
    id: 'call',
    role: 'tool',
    text: '',
    toolCallId: 'offer',
    toolName: 'ask',
    toolPhase: 'call',
    toolArguments: JSON.stringify({
      waiting: false,
      options: ['Ship it', 'Wait'].map((label) => ({ label })),
    }),
  };

  const result: Message = {
    id: 'result',
    role: 'tool',
    text: 'Shown under your answer.',
    toolCallId: 'offer',
    toolName: 'ask',
    toolPhase: 'result',
  };

  expect(suggestedReplies([call, result])).toEqual({ id: 'call', replies: ['Ship it', 'Wait'] });
  expect(suggestedReplies([call, { ...result, error: true }])).toBeUndefined();
  expect(suggestedReplies([result])).toBeUndefined();
});
