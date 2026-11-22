import { expect, test } from 'bun:test';

import type { Dashboard } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';

import { visibleConversations } from '@/web/chats/search/global-chat-search';
import { sidebarItems } from '@/web/tickets/filters';

import { linkedRows, projectSplits, runsUnfolded, withOrchestrators } from './fold';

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

  // Working lists the running one; the Chat list, the quiet one unless it's left out.
  const listed = (linked: Parameters<typeof sidebarItems>[2]) => {
    const { priority, excluded } = sidebarItems(dashboard([run, quiet]), 'chat', linked);

    return { working: priority.working.map(({ key }) => key), chat: !excluded.has('note-quiet') };
  };

  const named = {
    ...row(true),
    runs: [{ instance: { key: 'note-here' } }, { instance: { key: 'note-quiet' } }],
  };

  // While the row shows and names them, they're under that row and nowhere else.
  expect(listed([named])).toEqual({ working: [], chat: false });
  // Not named yet, or no row, as when that instance isn't answering, they keep their own.
  expect(listed([row(false)])).toEqual({ working: ['note-here'], chat: true });
  expect(listed([])).toEqual({ working: ['note-here'], chat: true });

  // A snoozed row folds them too, as Snoozed shows it with its runs.
  expect(listed(linkedRows({ waiting: [], working: [], snoozed: [named] }))).toEqual({
    working: [],
    chat: false,
  });
});

test("a run keeps its own row in a view that doesn't show its orchestrator's", () => {
  // A chat that staged its work: its runs are tickets, which only the Tickets views list.
  const orchestrator = chat('loader', { lane: 'split' });
  const run = chat('tests', { kind: 'coding', runOf, status: 'stopped' });
  const items = { ...dashboard([orchestrator]), tickets: [run] };

  expect(sidebarItems(items, 'conversation').excluded.has('tests')).toBe(false);
  // Recent shows the chat, so the run folds under it there.
  expect(sidebarItems(items, 'chat').excluded.has('tests')).toBe(true);

  // Working shows the orchestrator in every view, and its runs with it.
  const working = { ...items, chats: [{ ...orchestrator, status: 'running' as const }] };

  expect(sidebarItems(working, 'conversation').excluded.has('tests')).toBe(true);
});

test("a search filtered to tickets keeps a chat's staged run, under its orchestrator", () => {
  const orchestrator = chat('loader', { lane: 'split' });
  const run = chat('tests', { kind: 'coding', runOf });

  expect(
    visibleConversations([run], ['tickets'], [orchestrator, run]).map(({ key }) => key),
  ).toEqual(['loader']);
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

  expect(runsUnfolded({ waiting: false, runs, open: '' })).toBe(false);
  expect(runsUnfolded({ waiting: true, runs, open: '' })).toBe(true);
  expect(runsUnfolded({ waiting: false, runs, open: 'fixtures' })).toBe(true);
  expect(runsUnfolded({ chosen: false, waiting: true, runs, open: 'tests' })).toBe(false);
  expect(runsUnfolded({ chosen: true, waiting: false, runs, open: '' })).toBe(true);
});

// On the run's own instance, a split from another instance shows in the project the run works in.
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

  // A run outside every project keeps its own row.
  expect(splits).toEqual([{ row: split, repository: '/work/homelab' }]);
  expect(projectSplits([split], [{ ...run, archivedAt: '2026-11-13T00:00:00.000Z' }])).toEqual([]);
  // A split that doesn't list the run yet leaves the run its own row.
  expect(projectSplits([{ ...split, runs: [] }], [run])).toEqual([]);

  const { excluded } = sidebarItems(dashboard([run, loose]), 'projects', [split]);

  expect(excluded.has('chat-run')).toBe(true);
  expect(excluded.has('chat-loose')).toBe(false);
});
