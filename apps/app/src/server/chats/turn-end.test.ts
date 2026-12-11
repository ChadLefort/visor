import { expect, test } from 'bun:test';

import type { Message } from '@visor/shared/chats/transcript';

import { ownerQuestion, pendingQuestion } from './turn-end';

const asked: Message = {
  id: '2',
  role: 'tool',
  text: '',
  toolName: 'ask',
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

test('a request to run a command shows the command and offers no one-tap answers off the prompt', () => {
  const permission: Message = {
    ...asked,
    toolArguments: JSON.stringify({ question: 'Post it?', command: 'jira issue delete PROJ-1' }),
  };

  expect(pendingQuestion([permission])).toMatchObject({
    question: 'Post it?\n\njira issue delete PROJ-1',
    options: [],
  });
});

test('the owner is asked by an open question or suggested replies', () => {
  const report: Message = { id: '3', role: 'user', text: 'Done.', source: 'agent', agent: 'Scout' };

  const offer = (id: string, error?: boolean, question?: string): Message[] => [
    {
      id: `${id}:call`,
      role: 'tool',
      text: '',
      toolName: 'ask',
      toolCallId: id,
      toolPhase: 'call',
      toolArguments: JSON.stringify({
        question,
        waiting: false,
        options: ['Force push', 'Wait'].map((label) => ({ label })),
      }),
    },
    {
      id: `${id}:result`,
      role: 'tool',
      text: '',
      toolName: 'ask',
      toolCallId: id,
      toolPhase: 'result',
      error,
    },
  ];

  expect(ownerQuestion([asked, report])).toBe('Which one?');
  expect(ownerQuestion(offer('a', false, 'Force push now?'))).toBe('Force push now?');
  expect(ownerQuestion(offer('a'))).toBe('Suggested replies: Force push · Wait');
  expect(ownerQuestion([...offer('a'), { id: '4', role: 'user', text: 'Wait' }])).toBeUndefined();
  expect(ownerQuestion([...offer('a'), report])).toBeUndefined();
  expect(ownerQuestion(offer('a', true))).toBeUndefined();
  expect(ownerQuestion([{ id: '1', role: 'assistant', text: 'Done.' }])).toBeUndefined();
});

test('dismissed suggested replies ask nothing, but an older dismissal or a question still do', () => {
  const offer = (id: string): Message => ({
    id,
    role: 'tool',
    text: '',
    toolName: 'ask',
    toolPhase: 'call',
    toolArguments: JSON.stringify({
      question: 'Merge it?',
      waiting: false,
      options: [{ label: 'Yes' }],
    }),
  });

  expect(ownerQuestion([offer('a')], 'a')).toBeUndefined();
  expect(
    ownerQuestion([offer('a'), { id: '3', role: 'user', text: 'More' }, offer('b')], 'a'),
  ).toBe('Merge it?');
  expect(ownerQuestion([asked], asked.id)).toBe('Which one?');
});
