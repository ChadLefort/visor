import { expect, test } from 'bun:test';

import { TicketStatusSchema } from '../chats/ticket';
import type { Ticket } from '../chats/ticket';
import { generalTicket } from '../home/dashboard.fixture';
import { SplitSchema } from './orchestration';
import cases from './run-detail.fixtures.json';
import foldCases from './run-fold.fixtures.json';
import {
  orchestratorReason,
  runDetail,
  runOfLabel,
  runRowStatus,
  runStatus,
  runTitle,
  splitTitle,
  startLabel,
} from './runs';
import splitWords from './split-words.fixtures.json';

test('Needs you says which run waits and how many more do', () => {
  const run = (summary: string) => ({ key: summary, summary, kind: 'question' as const });

  expect(orchestratorReason({ runsWaiting: [run('Update the loader tests')] })).toBe(
    'Update the loader tests asks a question',
  );
  expect(
    orchestratorReason({
      runsWaiting: [
        run('Update the loader tests'),
        { ...run('Port the fixtures'), kind: 'approval' },
      ],
    }),
  ).toBe('Update the loader tests asks a question and 1 more');
  expect(orchestratorReason({ lane: 'split', question: 'Split into 3 conversations?' })).toBe(
    'Split into 3 conversations?',
  );
  expect(orchestratorReason({ question: 'Which light?' })).toBeUndefined();
  expect(
    orchestratorReason({
      splitProposed: true,
      question: 'Proposed a split into 2 parts, waiting for you to start it.',
    }),
  ).toBe('Proposed a split into 2 parts, waiting for you to start it.');
});

test('a split names itself and its Start button counts what it adds', () => {
  for (const { chat, more, count, title, start } of splitWords) {
    expect(splitTitle(more, chat)).toBe(title);
    expect(startLabel(count, more, chat)).toBe(start);
  }
});

test("a run's line names its stage, a project apart from the orchestrator's, and why it waits", () => {
  for (const { run, where, stops, detail, status, label } of cases) {
    const [parsed] = SplitSchema.shape.runs.parse([run]);

    expect(runDetail(parsed, where, stops)).toBe(detail);
    expect<{ status: string; label: string }>(runStatus(parsed)).toEqual({ status, label });
  }
});

test('a run elsewhere is named with its instance where it waits and where it shows', () => {
  const studio = { url: 'https://studio.example.test', name: 'Studio' };

  expect(
    orchestratorReason({
      runsWaiting: [
        {
          key: 'chat-fixtures',
          summary: 'Port the chamber fixtures',
          kind: 'question',
          instance: studio,
        },
      ],
    }),
  ).toBe('Port the chamber fixtures on Studio asks a question');
  expect(runTitle({ title: 'Port the chamber fixtures', instance: studio })).toBe(
    'Port the chamber fixtures on Studio',
  );
  expect(
    runOfLabel({ runOf: { key: 'chat-loader', summary: 'Rework the loader', instance: studio } }),
  ).toBe('a run of Rework the loader on Studio');
});

test("a run's own row shows how it ended as a run, not just that its chat went quiet", () => {
  const run: Ticket = {
    ...generalTicket,
    kind: 'chat',
    status: 'waiting',
    runOf: { key: 'chat-loader', summary: 'Rework the loader' },
  };

  expect(runRowStatus(run)).toEqual({ status: 'completed', label: 'Finished' });

  for (const [state, label] of [
    ['handed-back', 'Handed back'],
    ['stopped', 'Stopped'],
    ['failed', 'Failed'],
  ] as const) {
    expect(runRowStatus({ ...run, runOf: { ...run.runOf!, state } }).label).toBe(label);
  }
});

test.each(foldCases.marks)('a run marked $name', ({ status, kind, state, question, mark }) => {
  const run = {
    ...generalTicket,
    ...(question ? { question } : {}),
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- JSON widens the fixture's words
    ...({ status, kind, runOf: { key: 'loader', summary: 'Loader', state } } as Partial<Ticket>),
  };

  expect(runRowStatus(run).status).toBe(TicketStatusSchema.parse(mark));
});
