import { describe, expect, test } from 'bun:test';

import { generalTicket } from '../home/dashboard.fixture';
import { DEFAULT_WORKFLOW } from '../workflow/workflow-config';
import { lifecycleSteps } from './lifecycle-steps';
import fixtures from './lifecycle-steps.fixtures.json';
import { TicketSchema, TicketStatusSchema } from './ticket';
import type { Ticket } from './ticket';

type StageResult = Ticket['results'][number];

const result = (stage: StageResult['stage'], outcome: StageResult['outcome']): StageResult => ({
  stage,
  outcome,
  summary: 'Fixture',
  recordedAt: generalTicket.updatedAt,
});

const coding: Ticket = {
  ...generalTicket,
  kind: 'coding',
  source: 'jira',
  key: 'PROJ-1',
  stages: DEFAULT_WORKFLOW.stages.map(({ id, name }) => ({ id, name })),
};

const states = (ticket: Ticket) =>
  Object.fromEntries(lifecycleSteps(ticket).map((step) => [step.id, step.state]));

describe('lifecycle steps', () => {
  test('shows completed, skipped, current and pending coding stages', () => {
    const ticket: Ticket = {
      ...coding,
      stage: 'implement',
      status: 'blocked',
      results: [
        result('research', 'blocked'),
        result('research', 'completed'),
        result('branch', 'completed'),
        result('reproduce', 'skipped'),
      ],
    };

    expect(states(ticket)).toEqual({
      research: 'completed',
      branch: 'completed',
      reproduce: 'skipped',
      implement: 'blocked',
      validate: 'pending',
      review: 'pending',
      publish: 'pending',
      babysit: 'pending',
    });
    expect(lifecycleSteps(ticket).find((step) => step.current)?.statusLabel).toBe('Blocked');
  });

  test('stages run again after going back count as pending until done again', () => {
    const done = (
      ['research', 'branch', 'reproduce', 'implement', 'validate', 'review', 'publish'] as const
    ).map((stage) => result(stage, 'completed'));

    const ticket: Ticket = {
      ...coding,
      stage: 'validate',
      status: 'running',
      results: [
        ...done,
        { ...result('babysit', 'returned'), returnedTo: 'implement' },
        result('implement', 'completed'),
      ],
    };

    expect(states(ticket)).toEqual({
      research: 'completed',
      branch: 'completed',
      reproduce: 'completed',
      implement: 'completed',
      validate: 'running',
      review: 'pending',
      publish: 'pending',
      babysit: 'pending',
    });
  });
});

describe('lifecycle steps when finished', () => {
  test('a completed ticket has no current stage, its last one included', () => {
    const ticket: Ticket = {
      ...coding,
      stage: 'babysit',
      status: 'completed',
      results: coding.stages.map(({ id }) => result(id, 'completed')),
    };

    expect(lifecycleSteps(ticket).map((step) => step.current)).not.toContain(true);
    expect(new Set(Object.values(states(ticket)))).toEqual(new Set(['completed']));
  });
});

describe('lifecycle steps for a pipeline of the owner’s own', () => {
  test('shows the ticket’s own stages in its order, by the names it carries', () => {
    const ticket: Ticket = {
      ...coding,
      stage: 'code-review',
      status: 'running',
      stages: [
        { id: 'plan', name: 'Plan it' },
        { id: 'build', name: 'Build' },
        { id: 'code-review', name: 'Code review' },
      ],
      results: [
        result('plan', 'completed'),
        result('build', 'completed'),
        { ...result('code-review', 'returned'), returnedTo: 'build' },
        result('build', 'completed'),
      ],
    };

    expect(lifecycleSteps(ticket).map((step) => [step.label, step.state])).toEqual([
      ['Plan it', 'completed'],
      ['Build', 'completed'],
      ['Code review', 'running'],
    ]);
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
