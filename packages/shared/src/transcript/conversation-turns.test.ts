import { expect, it } from 'bun:test';

import type { Message } from '../chats/transcript';
import { conversationTurns } from './conversation-turns';

it('takes what the owner wrote and each stage for a turn, not reports or replies', () => {
  const messages: Message[] = [
    { id: 'asked', role: 'user', text: 'Fix the login' },
    { id: 'answered', role: 'assistant', text: 'Done' },
    { id: 'reported', role: 'user', source: 'agent', text: 'Nothing found' },
    {
      id: 'stage',
      role: 'user',
      source: 'workflow',
      text: 'Stage instructions',
      workflow: { stage: 'research' },
    },
  ];

  expect(conversationTurns(messages, [{ id: 'research', name: 'Research' }])).toEqual([
    { index: 0, kind: 'user', lead: 'User: ', text: 'Fix the login' },
    { index: 3, kind: 'stage', lead: 'Workflow · Research: ', text: 'Stage instructions' },
  ]);
});
