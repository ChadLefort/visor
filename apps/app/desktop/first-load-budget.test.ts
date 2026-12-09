import { expect, it } from 'bun:test';

import {
  FILE_BUDGET,
  fileOverages,
  firstLoadOverages,
  firstLoadSummary,
} from './first-load-budget';

type BudgetChunk = Parameters<typeof firstLoadOverages>[0][number];

const printed = firstLoadSummary([]).join('\n');
const budget = (pattern: RegExp) => Number(pattern.exec(printed)?.[1]);
const SETTINGS_CODE = budget(/^\/settings: code 0 of (\d+) bytes/m);
const SETTINGS_ICONS = budget(/^\/settings: .*, icons 0 of (\d+) bytes/m);
const ALL_ICONS = budget(/^all icon chunks: 0 of (\d+) bytes/m);

const chunk = (name: string, bytes: number, extra: Partial<BudgetChunk> = {}): BudgetChunk => ({
  fileName: `assets/${name}.js`,
  name,
  isEntry: false,
  facadeModuleId: null,
  imports: [],
  moduleIds: [`/stage/project/apps/app/src/${name}.tsx`],
  bytes,
  ...extra,
});

const route = (file: string, imports: string[] = []) =>
  chunk(file, 1000, {
    facadeModuleId: `/stage/project/apps/app/src/routes/${file}?tsr-split=component`,
    imports,
  });

const build = (entryImports: string[], extra: BudgetChunk[] = []) => [
  chunk('main', 10_000, { isEntry: true, imports: entryImports }),
  chunk('react', 15_000),
  route('_workspace.tsx'),
  route('settings.tsx'),
  ...extra,
];

it('passes pages within their budgets, without code they only load later', () => {
  const later = chunk('Conversation', 3_000_000);

  expect(firstLoadOverages(build(['assets/react.js'], [later]))).toEqual([]);
});

it('names the page, its size, its budget and the new chunk that pushed it over', () => {
  const added = chunk('Graph', 4_000_000);
  const overages = firstLoadOverages(build(['assets/react.js', 'assets/Graph.js'], [added]));
  const bytes = 10_000 + 15_000 + 1000 + added.bytes;

  expect(overages).toHaveLength(5);
  expect(overages).toContain(
    `/settings loads ${bytes} bytes of JavaScript besides icons first, over its ${SETTINGS_CODE} byte budget. Largest new chunk: Graph (${Math.round(added.bytes / 1024)} kB).`,
  );
});

it('names the shared chunk that grew most when nothing new arrived', () => {
  const grown = chunk('react', 3_000_000);

  const [first] = firstLoadOverages([
    chunk('main', 10_000, { isEntry: true, imports: ['assets/react.js'] }),
    grown,
    route('settings.tsx'),
  ]);

  expect(first).toMatch(/No new chunk over 20 kB; react grew most, by \d+ kB to 2930 kB\.$/);
});

it("counts a route's static imports only for the pages that load that route", () => {
  const agenda = chunk('Agenda', 2_400_000);

  const overages = firstLoadOverages(
    build(['assets/react.js'], [route('_workspace.calendar.tsx', ['assets/Agenda.js']), agenda]),
  );

  expect(overages).toHaveLength(1);
  expect(overages[0]).toStartWith('/calendar loads ');
  expect(overages[0]).toEndWith('Largest new chunk: Agenda (2344 kB).');
});

const ICONS = '/stage/project/node_modules/lucide-react/dist/esm/icons';

const icons = (name: string, bytes: number) =>
  chunk(name, bytes, {
    moduleIds: [`${ICONS}/house.js`, `${ICONS}/settings.js`],
  });

it('counts a chunk as icons only when every module in it is a lucide-react icon', () => {
  const summary = firstLoadSummary([
    icons('icons', 500),
    chunk('mixed', 700, {
      moduleIds: [`${ICONS}/house.js`, '/stage/project/apps/app/src/web/Home.tsx'],
    }),
    chunk('lucide', 900, {
      moduleIds: ['/stage/project/node_modules/lucide-react/dist/esm/createLucideIcon.js'],
    }),
    chunk('empty', 1100, { moduleIds: [] }),
  ]);

  expect(summary.at(-1)).toStartWith('all icon chunks: 500 of ');
});

it("keeps icons out of a page's code bytes and holds them to the icon budget", () => {
  const regrouped = icons('icons', SETTINGS_ICONS);
  const fits = build(['assets/react.js', 'assets/icons.js'], [regrouped]);

  expect(firstLoadOverages(fits)).toEqual([]);
  expect(firstLoadSummary(fits)).toContain(
    `/settings: code ${10_000 + 15_000 + 1000} of ${SETTINGS_CODE} bytes, icons ${regrouped.bytes} of ${SETTINGS_ICONS} bytes`,
  );

  const grown = icons('icons', SETTINGS_ICONS + 1);

  expect(firstLoadOverages(build(['assets/react.js', 'assets/icons.js'], [grown]))).toEqual([
    `/settings loads ${grown.bytes} bytes of icons first, over its ${SETTINGS_ICONS} byte icon budget.`,
  ]);
});

it('fails a build whose icon chunks add up past their budget, even ones loaded later', () => {
  const all = icons('lucide-all', ALL_ICONS + 1);

  expect(firstLoadOverages(build(['assets/react.js'], [all]))).toEqual([
    `The build's icon chunks add up to ${all.bytes} bytes, over their ${ALL_ICONS} byte budget.`,
  ]);
});

it('fails any one script over the budget for one file, loaded first or later, and only scripts', () => {
  expect(
    fileOverages([
      { fileName: 'assets/index.js', bytes: FILE_BUDGET + 1 },
      { fileName: 'assets/later.js', bytes: FILE_BUDGET },
      { fileName: 'assets/photo.png', bytes: FILE_BUDGET * 2 },
    ]),
  ).toEqual([
    `assets/index.js is ${FILE_BUDGET + 1} bytes, over the ${FILE_BUDGET} byte budget for one file.`,
  ]);
});
