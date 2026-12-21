import { expect, test } from 'bun:test';

import type { Ticket } from '../chats/ticket';
import { priorityItems } from '../needs-you/priority';
import { applyCompletionView } from './completion-views';
import fixtures from './completion-views.fixtures.json';
import { conversationsOf } from './dashboard';
import type { Dashboard } from './dashboard';

type Conversation = (typeof fixtures.conversations)[number];

const conversation = ({ key, kind, status, completion, question, runsWaiting }: Conversation) =>
  ({
    key,
    source: 'local',
    kind,
    summary: key,
    description: '',
    conversationId: key,
    mode: 'manual',
    status,
    stage: 'research',
    stages: [],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
    results: [],
    completion: { id: completion, at: '2026-01-02T00:00:00Z' },
    unseenCompletion: true,
    ...(question ? { question } : {}),
    ...(runsWaiting ? { runsWaiting } : {}),
  }) as Ticket;

const dashboard: Dashboard = {
  tickets: fixtures.conversations.filter(({ kind }) => kind !== 'chat').map(conversation),
  chats: fixtures.conversations.filter(({ kind }) => kind === 'chat').map(conversation),
  jira: { enabled: false, baseline: false },
  archivedCount: 0,
  doneTodos: 0,
  capabilities: { chrome: false },
};

test.each(fixtures.cases)('$name', ({ view, waiting, unseen }) => {
  const viewed = applyCompletionView(dashboard, view);

  expect(
    priorityItems(viewed)
      .waiting.map(({ key }) => key)
      .toSorted(),
  ).toEqual(waiting);
  expect(
    conversationsOf(viewed)
      .filter((item) => item.unseenCompletion)
      .map(({ key }) => key)
      .toSorted(),
  ).toEqual(unseen);
});
