import { expect, test } from 'bun:test';

import type { Message } from '@visor/shared/types';

import { ownerQuestion, pendingQuestion } from './turn-end';

const asked: Message = {
  id: '2',
  role: 'tool',
  text: '',
  toolName: 'ask_question',
  toolPhase: 'call',
  toolArguments: JSON.stringify({
    question: 'Which one?',
    options: [{ label: 'This' }, { label: 'That' }],
  }),
};

test("a question stays open through a background subagent's report until the owner answers", () => {
  const report: Message = { id: '3', role: 'user', text: 'Done.', source: 'agent', agent: 'Scout' };

  expect(pendingQuestion([asked, report])?.question).toBe('Which one?');
  expect(pendingQuestion([asked, report, { id: '4', role: 'user', text: 'This' }])).toBeUndefined();
});

test('the owner is asked by an open question or suggested replies', () => {
  const report: Message = { id: '3', role: 'user', text: 'Done.', source: 'agent', agent: 'Scout' };

  const offer = (id: string, error?: boolean, question?: string): Message[] => [
    {
      id: `${id}:call`,
      role: 'tool',
      text: '',
      toolName: 'suggest_replies',
      toolCallId: id,
      toolPhase: 'call',
      toolArguments: JSON.stringify({ question, replies: ['Force push', 'Wait'] }),
    },
    {
      id: `${id}:result`,
      role: 'tool',
      text: '',
      toolName: 'suggest_replies',
      toolCallId: id,
      toolPhase: 'result',
      error,
    },
  ];

  expect(ownerQuestion([asked, report])).toBe('Which one?');
  // The question heads the replies; an offer from before it was asked for lists them.
  expect(ownerQuestion(offer('a', false, 'Force push now?'))).toBe('Force push now?');
  expect(ownerQuestion(offer('a'))).toBe('Suggested replies: Force push · Wait');
  expect(ownerQuestion([...offer('a'), { id: '4', role: 'user', text: 'Wait' }])).toBeUndefined();
  // The buttons go with any message after them, so the chat no longer waits on them.
  expect(ownerQuestion([...offer('a'), report])).toBeUndefined();
  expect(ownerQuestion(offer('a', true))).toBeUndefined();
  expect(ownerQuestion([{ id: '1', role: 'assistant', text: 'Done.' }])).toBeUndefined();
});
