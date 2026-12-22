import { expect, test } from 'bun:test';

import { filterOptions, WORK_FILTERS } from '@visor/shared/chats/chat-filters';
import { TicketStatusSchema } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { withSections } from '@visor/shared/home/dashboard.fixture';
import { runsUnder, runsUnfolded } from '@visor/shared/workflow/run-rows';
import { runRowStatus } from '@visor/shared/workflow/runs';

import { visibleConversations } from '~/web/chats/search/global-chat-search';
import { sidebarItems } from '~/web/tickets/filters';

import { linkedRows, projectSplits, withOrchestrators } from './fold';
import foldCases from './run-fold.fixtures.json';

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

  expect(shown).toEqual(['loader']);
  expect(pins).toEqual([]);

  for (const run of runs) expect(excluded.has(run.key)).toBe(true);
});

test('a run whose orchestrator is archived or gone keeps its own row', () => {
  const run = chat('tests', { runOf, status: 'running' });
  const archived = chat('loader', { archivedAt: '2026-11-12T10:00:00.000Z' });

  for (const items of [[run], [archived, run]]) {
    expect(sidebarItems(dashboard(items)).priority.working.map(({ key }) => key)).toEqual([
      'tests',
    ]);
  }
});

test("a run here folds under its orchestrator's row from another instance, once that row names it", () => {
  const studio = { url: 'https://studio.example.test', name: 'Studio' };

  const run = chat('note-here', {
    status: 'running',
    runOf: { key: 'chat-split', summary: 'Split it', instance: studio },
  });

  const row = (named: boolean) => ({
    key: 'chat-split',
    instance: studio,
    runs: named ? [{ instance: { key: 'note-here' } }] : [{ instance: { key: 'note-studio' } }],
  });

  const quiet = { ...run, key: 'note-quiet', status: 'completed' as const };

  const listed = (linked: Parameters<typeof sidebarItems>[2]) => {
    const { priority, excluded } = sidebarItems(dashboard([run, quiet]), 'chat', linked);

    return { working: priority.working.map(({ key }) => key), chat: !excluded.has('note-quiet') };
  };

  const named = {
    ...row(true),
    runs: [{ instance: { key: 'note-here' } }, { instance: { key: 'note-quiet' } }],
  };

  expect(listed([named])).toEqual({ working: [], chat: false });
  expect(listed([row(false)])).toEqual({ working: ['note-here'], chat: true });
  expect(listed([])).toEqual({ working: ['note-here'], chat: true });

  expect(listed(linkedRows({ waiting: [], working: [], snoozed: [named] }))).toEqual({
    working: [],
    chat: false,
  });
});

test("a run keeps its own row in a view that doesn't show its orchestrator's", () => {
  const orchestrator = chat('loader', { lane: 'split' });
  const run = chat('tests', { kind: 'coding', runOf, status: 'stopped' });
  const items = withSections({ ...dashboard([orchestrator]), tickets: [run] });

  expect(sidebarItems(items, 'work').excluded.has('tests')).toBe(false);
  expect(sidebarItems(items, 'chat').excluded.has('tests')).toBe(true);

  const working = { ...items, chats: [{ ...orchestrator, status: 'running' as const }] };

  expect(sidebarItems(working, 'work').excluded.has('tests')).toBe(true);
});

test("a search filtered to tickets keeps a chat's staged run, under its orchestrator", () => {
  const orchestrator = chat('loader', { lane: 'split' });
  const run = chat('tests', { kind: 'coding', runOf });

  expect(
    visibleConversations(
      filterOptions(WORK_FILTERS, [run], [], []),
      [run],
      ['tickets'],
      [orchestrator, run],
    ).map(({ key }) => key),
  ).toEqual(['loader']);
});

test('a search that finds a run lists its orchestrator in its place, once', () => {
  const orchestrator = chat('loader', { lane: 'split' });
  const other = chat('lights');
  const all = [orchestrator, other, chat('tests', { runOf }), chat('fixtures', { runOf })];
  const found = [all[2], other, all[3]];

  expect(withOrchestrators(found, all).map(({ key }) => key)).toEqual(['loader', 'lights']);
});

test('a split from another instance goes in the project its run here works in, and folds the run', () => {
  const mac = { url: 'https://mac.example.test' };
  const runOf = { key: 'chat-split', summary: 'Split it', instance: { ...mac, name: 'Mac' } };
  const run = chat('chat-run', { repository: '/work/homelab', runOf });
  const loose = chat('chat-loose', { runOf: { ...runOf, key: 'chat-other' } });

  const split = {
    key: 'chat-split',
    instance: mac,
    runs: [{ instance: { key: 'chat-run' } }, { instance: { key: 'chat-elsewhere' } }],
  };

  const other = { key: 'chat-other', instance: mac, runs: [{ instance: { key: 'chat-loose' } }] };
  const splits = projectSplits([split, other], [run, loose]);

  expect(splits).toEqual([{ row: split, repository: '/work/homelab' }]);
  expect(projectSplits([split], [{ ...run, archivedAt: '2026-11-13T00:00:00.000Z' }])).toEqual([]);
  expect(projectSplits([{ ...split, runs: [] }], [run])).toEqual([]);

  const { excluded } = sidebarItems(dashboard([run, loose]), 'work', [split]);

  expect(excluded.has('chat-run')).toBe(true);
  expect(excluded.has('chat-loose')).toBe(false);
});

test.each(foldCases.folds)('shared fold: $name', ({ items, shown, folded }) => {
  const chats = items.map((item) =>
    chat(item.key, {
      ...('runOf' in item && item.runOf ? { runOf: { key: item.runOf, summary: item.runOf } } : {}),
      ...('archived' in item ? { archivedAt: '2026-11-12T10:00:00.000Z' } : {}),
    }),
  );

  const listed = chats.filter(({ key, archivedAt }) => shown.includes(key) && !archivedAt);

  expect([...runsUnder(chats, new Set(listed.map(({ key }) => key)))]).toEqual(folded);
});

test.each(foldCases.unfolds)(
  'shared unfold: $name',
  ({ chosen, waiting, runs, open, unfolded }) => {
    expect(runsUnfolded({ chosen, waiting, runs: runs.map((key) => ({ key })), open })).toBe(
      unfolded,
    );
  },
);

test.each(foldCases.marks)('shared mark: $name', ({ status, kind, state, question, mark }) => {
  const run = chat('tests', {
    ...(question ? { question } : {}),
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- JSON widens the fixture's words
    ...({ status, kind, runOf: { ...runOf, state } } as Partial<Ticket>),
  });

  expect(runRowStatus(run).status).toBe(TicketStatusSchema.parse(mark));
});