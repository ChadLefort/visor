import type { ConversationSnapshot } from '@visor/shared/conversation';
import type { TicketStatus } from '@visor/shared/types';

import { generalTicket } from '@/web/local-tasks/test-fixtures';

export const activityScenarios = [
  'waiting-model',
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
    agent: {
      model: {
        provider: 'fixture',
        id: 'fixture',
        name: 'Fixture',
        contextWindow: 10000,
        thinkingLevels: [],
      },
      thinkingLevel: 'off',
      fast: false,
      context: { tokens: 0, window: 10000, estimated: false },
      quota: { reason: 'Fixture' },
    },
    messages: [{ id: 'request', role: 'user', text: 'Review the activity presentation.' }],
    partial: scenario === 'partial' ? 'Here is the review.' : '',
    tools:
      scenario === 'tool'
        ? [{ id: 'tool', name: 'read', arguments: '{"path":"DESIGN.md"}', output: '' }]
        : [],
    pending: [],
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, models: [] },
    responseActivity:
      status === 'running'
        ? {
            id: 'turn',
            since,
            thinking: scenario === 'thinking' ? true : undefined,
            retryAt: scenario === 'retry' ? '2099-01-01T00:00:00Z' : undefined,
          }
        : undefined,
  };
};
