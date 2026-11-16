import { expect, test } from 'bun:test';

import type { Dashboard } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';

import { sidebarItems } from '@/web/tickets/filters';

import { runsUnfolded, withOrchestrators } from './fold';

const chat = (key: string, change: Partial<Ticket> = {}): Ticket => ({
  key,
  source: 'local',
  kind: 'chat',
  summary: key,
  description: '',
  conversationId: `conversation-${key}`,
  mode: 'manual',
  status: 'waiting',
  stage: 'research',
  stages: [],
  results: [],
  createdAt: '2026-11-12T08:00:00.000Z',
  updatedAt: '2026-11-12T09:00:00.000Z',
  ...change,
});

const dashboard = (chats: Ticket[]): Dashboard => ({
  tickets: [],
  chats,
  jira: { enabled: false, baseline: false },
  archivedCount: 0,
  archivedTickets: 0,
  doneTodos: 0,
  capabilities: { chrome: false },
});

const runOf = { key: 'loader', summary: 'Rework the loader' };

test('a run never shows a row of its own while the conversation that started it is listed', () => {
  const runs = [
    chat('tests', { runOf, status: 'running' }),
    chat('fixtures', { runOf, question: 'Keep the snapshots?' }),
    chat('cache', { runOf, snoozedUntil: '2099-01-01T00:00:00.000Z' }),
  ];

  const orchestrator = chat('loader', {
    lane: 'split',
    status: 'running',
    runsWaiting: [{ key: 'fixtures', summary: 'fixtures', kind: 'question' }],
  });

  const { priority, pins, excluded } = sidebarItems({
    ...dashboard([orchestrator, ...runs]),
    pins: [{ kind: 'item', key: 'tests' }],
  });

  const shown = [...priority.waiting, ...priority.working, ...priority.snoozed].map(
    ({ key }) => key,
  );

  // The orchestrator shows once, in Needs you for its waiting run, and its runs fold under it.
  expect(shown).toEqual(['loader']);
  expect(pins).toEqual([]);

  for (const run of runs) expect(excluded.has(run.key)).toBe(true);
});

test('a run whose orchestrator is archived or gone keeps its own row', () => {
  const run = chat('tests', { runOf, status: 'running' });
  const archived = chat('loader', { archivedAt: '2026-11-12T10:00:00.000Z' });

  for (const items of [[run], [archived, run]])
    expect(sidebarItems(dashboard(items)).priority.working.map(({ key }) => key)).toEqual([
      'tests',
    ]);
});

test('a search that finds a run lists its orchestrator in its place, once', () => {
  const orchestrator = chat('loader', { lane: 'split' });
  const other = chat('lights');
  const all = [orchestrator, other, chat('tests', { runOf }), chat('fixtures', { runOf })];
  const found = [all[2]!, other, all[3]!];

  expect(withOrchestrators(found, all).map(({ key }) => key)).toEqual(['loader', 'lights']);
});

test('runs show while one waits or is open, until the owner says otherwise', () => {
  const runs = [{ key: 'tests' }, { key: 'fixtures' }];
  const waiting = { runsWaiting: [{ key: 'tests', summary: 'tests', kind: 'question' as const }] };

  expect(runsUnfolded({ orchestrator: {}, runs, open: '' })).toBe(false);
  expect(runsUnfolded({ orchestrator: waiting, runs, open: '' })).toBe(true);
  expect(runsUnfolded({ orchestrator: {}, runs, open: 'fixtures' })).toBe(true);
  expect(runsUnfolded({ chosen: false, orchestrator: waiting, runs, open: 'tests' })).toBe(false);
  expect(runsUnfolded({ chosen: true, orchestrator: {}, runs, open: '' })).toBe(true);
});
