import { expect, it } from 'bun:test';

import {
  type BudgetChunk,
  BUDGETED_CHUNKS,
  FIRST_LOAD_BUDGETS,
  firstLoadOverages,
} from './first-load-budget';

const chunk = (name: string, bytes: number, extra: Partial<BudgetChunk> = {}): BudgetChunk => ({
  fileName: `assets/${name}.js`,
  name,
  isEntry: false,
  facadeModuleId: null,
  imports: [],
  bytes,
  ...extra,
});

const route = (file: string, imports: string[] = []) =>
  chunk(file, 1000, {
    facadeModuleId: `/stage/project/apps/app/src/routes/${file}?tsr-split=component`,
    imports,
  });

// A build every page fits: the shared tanstack chunk at its budgeted size and a small entry.
const build = (entryImports: string[], extra: BudgetChunk[] = []) => [
  chunk('main', 10_000, { isEntry: true, imports: entryImports }),
  chunk('tanstack', BUDGETED_CHUNKS.tanstack),
  route('_workspace.tsx'),
  route('settings.tsx'),
  ...extra,
];

it('passes pages within their budgets, without code they only load later', () => {
  const later = chunk('Conversation', 3_000_000);

  expect(firstLoadOverages(build(['assets/tanstack.js'], [later]))).toEqual([]);
});

it('names the page, its size, its budget and the new chunk that pushed it over', () => {
  const added = chunk('Graph', 2_600_000);
  const overages = firstLoadOverages(build(['assets/tanstack.js', 'assets/Graph.js'], [added]));
  const bytes = 10_000 + BUDGETED_CHUNKS.tanstack + 1000 + added.bytes;

  expect(overages).toHaveLength(5);
  expect(overages).toContain(
    `/settings loads ${bytes} bytes of JavaScript first, over its ${FIRST_LOAD_BUDGETS['/settings']} byte budget. Largest new chunk: Graph (${Math.round(added.bytes / 1024)} kB).`,
  );
});

it('names the shared chunk that grew most when nothing new arrived', () => {
  const grown = chunk('tanstack', BUDGETED_CHUNKS.tanstack + 1_600_000);

  const [first] = firstLoadOverages([
    chunk('main', 10_000, { isEntry: true, imports: ['assets/tanstack.js'] }),
    grown,
    route('settings.tsx'),
  ]);

  expect(first).toEndWith('No new chunk over 20 kB; tanstack grew most, by 1563 kB to 1990 kB.');
});

it("counts a route's static imports only for the pages that load that route", () => {
  const agenda = chunk('Agenda', 2_400_000);

  const overages = firstLoadOverages(
    build(['assets/tanstack.js'], [route('_workspace.calendar.tsx', ['assets/Agenda.js']), agenda]),
  );

  expect(overages).toHaveLength(1);
  expect(overages[0]).toStartWith('/calendar loads ');
  expect(overages[0]).toEndWith('Largest new chunk: Agenda (2344 kB).');
});
