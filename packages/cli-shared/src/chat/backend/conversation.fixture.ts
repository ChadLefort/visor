import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { orderedSections } from '@visor/shared/sections/section-order';

export const chatTicket = {
  ...generalTicket,
  key: 'chat-1',
  kind: 'chat',
  summary: 'Fix the login redirect',
  status: 'waiting',
  stages: [],
} satisfies ConversationSnapshot['ticket'];

export const helper: StageAgentProgress = {
  id: 'a1',
  role: 'reviewer',
  assignment: 'Check the fix',
  agentName: 'tester',
  status: 'running',
  statusLabel: 'Working',
};

export const conversationFixture = (
  changes: Partial<ConversationSnapshot> = {},
): ConversationSnapshot => ({
  ticket: chatTicket,
  agent: {
    model: {
      provider: 'anthropic',
      id: 'claude-opus-5-6',
      name: 'Claude Opus 5.6',
      contextWindow: 1_000_000,
      thinkingLevels: ['off', 'low', 'high'],
    },
    thinkingLevel: 'high',
    fast: false,
    context: { tokens: 120_000, window: 1_000_000, estimated: false },
    quota: { reason: 'Fixture' },
  },
  messages: [
    { id: 'asked', role: 'user', text: 'Why does login send me to a blank page?' },
    { id: 'answered', role: 'assistant', text: 'The redirect drops the path. I can fix it.' },
  ],
  partial: '',
  tools: [],
  pending: [],
  usage: {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    cost: 0,
    costLabel: '$0.00',
    models: [],
  },
  ...changes,
});

export const dashboardFixture = (changes: Partial<Dashboard> = {}): Dashboard => {
  const dashboard = {
    tickets: [],
    chats: [chatTicket],
    archivedCount: 0,
    doneTodos: 0,
    jira: { enabled: false, baseline: false },
    capabilities: { chrome: false },
    vim: true,
    ...changes,
  };

  const paths = dashboard.projects?.map(({ path }) => path) ?? [];

  return { sections: orderedSections(conversationsOf(dashboard), paths, {}), ...dashboard };
};
