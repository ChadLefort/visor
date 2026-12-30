import type { AgentStatus, ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { TicketStatus } from '@visor/shared/chats/ticket';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';

export const activityScenarios = [
  'thinking',
  'retry',
  'partial',
  'tool',
  'waiting',
  'approval',
  'blocked',
  'stopped',
  'completed',
] as const;

export type ActivityScenario = (typeof activityScenarios)[number];

const statusFor = (scenario: ActivityScenario): TicketStatus => {
  switch (scenario) {
    case 'waiting':
    case 'approval':
    case 'blocked':
    case 'stopped':
    case 'completed':
      return scenario;
    default:
      return 'running';
  }
};

export const fixtureAgent: AgentStatus = {
  model: {
    provider: 'fixture',
    id: 'fixture',
    name: 'Fixture',
    contextWindow: 10_000,
    thinkingLevels: [],
  },
  thinkingLevel: 'off',
  fast: false,
  context: { tokens: 0, window: 10_000, estimated: false },
  quota: { reason: 'Fixture' },
};

export const activitySnapshot = (
  scenario: ActivityScenario,
  since: string,
): ConversationSnapshot => {
  const status = statusFor(scenario);

  return {
    ticket: {
      ...generalTicket,
      key: 'activity-ticket',
      summary: 'Review the activity presentation',
      status,
      unseenCompletion: status === 'completed' ? true : undefined,
    },
    agent: fixtureAgent,
    messages: [{ id: 'request', role: 'user', text: 'Review the activity presentation.' }],
    partial: scenario === 'partial' ? 'Here is the review.' : '',
    tools:
      scenario === 'tool'
        ? [{ id: 'tool', name: 'read', arguments: '{"path":"DESIGN.md"}', output: '' }]
        : [],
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
    responseActivity:
      status === 'running'
        ? {
            id: 'turn',
            since,
            retryAt: scenario === 'retry' ? '2099-01-01T00:00:00Z' : undefined,
          }
        : undefined,
  };
};
