import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { TicketSchema } from '../types';
import type { Ticket } from '../types';
import { statusLine, waitingWords } from './needs-you-words';
import type { RemoteItem } from './priority';
import lines from './status-lines.fixtures.json';

const ticket = (fields: Partial<Ticket> = {}): Ticket => ({
  key: 'TEST-1',
  source: 'jira',
  kind: 'coding',
  summary: 'Fix the login bug',
  description: '',
  conversationId: 'conversation-1',
  mode: 'manual',
  status: 'waiting',
  stage: 'implement',
  stages: [{ id: 'implement', name: 'Build' }] as Ticket['stages'],
  results: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...fields,
});

const linked = (fields: Partial<RemoteItem> = {}): RemoteItem => ({
  key: 'chat-1',
  summary: 'Run the audit',
  status: 'waiting',
  updatedAt: '2026-01-01T00:00:00.000Z',
  instance: { url: 'https://studio.example.test', name: 'Studio' },
  ...fields,
});

test('says what an agent waits on the owner for, the most pressing first', () => {
  const glados = {
    instance: { url: 'https://glados.example.test', name: 'GLaDOS' },
    chat: { key: 'chat-remote', summary: 'Run the audit' },
    kind: 'question' as const,
  };

  expect(waitingWords(ticket({ remoteWaiting: glados, question: 'Which branch?' }))).toBe(
    'GLaDOS asks a question',
  );

  expect(
    waitingWords(
      ticket({
        question: 'Which branch?',
        runsWaiting: [
          {
            key: 'run-1',
            summary: 'Port the fixtures',
            kind: 'approval',
            instance: { name: 'Studio' },
          },
          { key: 'run-2', summary: 'Update the tests', kind: 'question' },
        ],
      } as Partial<Ticket>),
    ),
  ).toBe('Port the fixtures on Studio needs your approval and 1 more');

  expect(waitingWords(ticket({ question: 'Which branch?' }))).toBe('Which branch?');
});

test('words a blocker as people read it, without the harness block the model gets', () => {
  const blocker = '<harness>\n[error] Tool screen_open is not available\n</harness>';

  expect(waitingWords(ticket({ status: 'blocked', blocker }))).toBe(
    'Tool screen_open is not available',
  );
  expect(waitingWords(ticket({ status: 'blocked', blocker: '<harness></harness>' }))).toBe(
    'Blocked',
  );
  expect(waitingWords(ticket({ status: 'blocked' }))).toBe('Blocked');
});

test('an approval names the last result when there is one, as the stage calls it', () => {
  const results: Ticket['results'] = [
    {
      stage: 'implement',
      outcome: 'completed',
      summary: 'Built it',
      recordedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  expect(waitingWords(ticket({ status: 'approval', results }))).toBe('Build completed');
  expect(waitingWords(ticket({ status: 'approval' }))).toBe('Waiting for approval');
  expect(waitingWords(linked({ status: 'approval' }))).toBe('Waiting for approval');
});

test('a conversation that just answered says whether it finished or replied', () => {
  expect(waitingWords(ticket({ unseenCompletion: true }))).toBe('Finished');
  expect(waitingWords(ticket({ status: 'completed' }))).toBe('Finished');
  expect(waitingWords(ticket())).toBe('Replied');
  expect(waitingWords(linked({ status: 'blocked' }))).toBe('Blocked');
});

// The iPhone app reads the same cases for the line it shows under a conversation.
test.each(lines)('a status line: $name', ({ ticket, line }) => {
  expect(statusLine(z.parse(TicketSchema, ticket))).toBe(line);
});
