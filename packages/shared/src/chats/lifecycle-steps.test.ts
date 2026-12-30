import { describe, expect, test } from 'bun:test';

import { generalTicket } from '../home/dashboard.fixture';
import { DEFAULT_WORKFLOW } from '../workflow/workflow-config';
import { lifecycleSteps } from './lifecycle-steps';
import fixtures from './lifecycle-steps.fixtures.json';
import { TicketSchema, TicketStatusSchema } from './ticket';
import type { Ticket } from './ticket';

const coding: Ticket = {
  ...generalTicket,
  kind: 'coding',
  source: 'jira',
  key: 'PROJ-1',
  stages: DEFAULT_WORKFLOW.stages.map(({ id, name }) => ({ id, name })),
};

describe('lifecycle steps', () => {
  test('are labelled as the ticket names its stages, the current one with its status', () => {
    const ticket: Ticket = {
      ...coding,
      stage: 'build',
      status: 'blocked',
      stages: [
        { id: 'plan', name: 'Plan it' },
        { id: 'build', name: 'Build' },
      ],
    };

    expect(lifecycleSteps(ticket).map((step) => step.label)).toEqual(['Plan it', 'Build']);
    expect(lifecycleSteps(ticket).find((step) => step.current)?.statusLabel).toBe('Blocked');
  });

  test('says how many runs wait on the owner where the stage that started them is', () => {
    const waiting = (count: number): Ticket => ({
      ...coding,
      stage: 'implement',
      status: 'running',
      lane: 'split',
      runsWaiting: Array.from({ length: count }, (_, index) => ({
        key: `chat-${index}`,
        summary: `Part ${index}`,
        kind: 'question' as const,
      })),
    });

    const label = (ticket: Ticket) =>
      lifecycleSteps(ticket).find((step) => step.current)?.statusLabel;

    expect(label(waiting(1))).toBe('1 run needs you');
    expect(label(waiting(2))).toBe('2 runs need you');
    expect(label(waiting(0))).toBeUndefined();
  });
});

describe('lifecycle steps the native apps share', () => {
  test.each(fixtures.map((fixture) => [fixture.name, fixture] as const))(
    '%s',
    (_name, { ticket, steps }) => {
      const read: Ticket = {
        ...coding,
        ...ticket,
        status: TicketStatusSchema.parse(ticket.status),
        results: TicketSchema.shape.results.parse(ticket.results),
      };

      expect<{ id: string; state: string; current: boolean }[]>(
        lifecycleSteps(read).map(({ id, state, current }) => ({ id, state, current })),
      ).toEqual(steps);
    },
  );
});
