import { expect, test } from 'bun:test';

import type { AgentCard, SentCard } from '@visor/editor/host';
import type { Ticket } from '@visor/shared/types';

import { phoneThreads } from './phone-comments';
import fixtures from './phone-comments.fixtures.json';

const conversation: Ticket = {
  key: 'TEST-431',
  source: 'jira',
  kind: 'coding',
  summary: 'Add the greeting banner',
  description: '',
  conversationId: 'conversation-1',
  mode: 'manual',
  status: 'running',
  stage: 'implement',
  stages: [{ id: 'implement', name: 'Implement' }],
  results: [],
  createdAt: '2026-11-20T08:00:00.000Z',
  updatedAt: '2026-11-20T08:00:00.000Z',
};

// JSON's types are too loose for the cards, so the fixture says what they are.
type FixtureCards = {
  sent: SentCard[];
  agent: (Omit<AgentCard, 'conversation'> & { conversation: { key: string; summary: string } })[];
};

const cardsOf = ({ sent, agent }: FixtureCards) => ({
  sent,
  agent: agent.map((card): AgentCard => ({
    ...card,
    conversation: { ...conversation, ...card.conversation },
  })),
});

// The iPhone app decodes the same threads, and its tests order them.
for (const { name, cards, threads } of fixtures)
  test(`hands the app ${name}, labelled and saying which take a reply`, () => {
    expect(phoneThreads(cardsOf(cards as unknown as FixtureCards))).toEqual(
      threads as ReturnType<typeof phoneThreads>,
    );
  });
