import { expect, it, spyOn } from 'bun:test';

import { firstLoadBudget } from './first-load-budget';

type BudgetChunk = {
  fileName: string;
  name: string;
  isEntry: boolean;
  facadeModuleId: string | null;
  imports: string[];
  moduleIds: string[];
  bytes: number;
};

type Asset = { fileName: string; bytes: number };

const check = async (chunks: BudgetChunk[], assets: Asset[] = []) => {
  const { writeBundle } = firstLoadBudget();

  if (typeof writeBundle !== 'function') throw new Error('The budget has no writeBundle hook.');

  const bundle = Object.fromEntries([
    ...chunks.map(({ bytes, ...chunk }) => [
      chunk.fileName,
      { ...chunk, type: 'chunk', code: 'x'.repeat(bytes) },
    ]),
    ...assets.map(({ fileName, bytes }) => [
      fileName,
      { type: 'asset', fileName, source: 'x'.repeat(bytes) },
    ]),
  ]);

  const printed: string[] = [];

  const info = spyOn(console, 'info').mockImplementation((text: string) => {
    printed.push(text);
  });

  try {
    await writeBundle.call({} as never, {} as never, bundle as never);

    return { summary: printed.join('\n').split('\n'), overages: [] as string[] };
  } catch (error) {
    if (!(error instanceof Error)) throw error;

    return { summary: printed.join('\n').split('\n'), overages: error.message.split('\n') };
  } finally {
    info.mockRestore();
  }
};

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

const printed = (await check([chunk('tiny', 0)])).summary.join('\n');
const budget = (pattern: RegExp) => Number(pattern.exec(printed)?.[1]);
const SETTINGS_CODE = budget(/^\/settings: code 0 of (\d+) bytes/m);
const SETTINGS_ICONS = budget(/^\/settings: .*, icons 0 of (\d+) bytes/m);
const ALL_ICONS = budget(/^all icon chunks: 0 of (\d+) bytes/m);
const FILE_BUDGET = budget(/^largest file: assets\/tiny\.js at 0 of (\d+) bytes/m);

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

const fileOverage = ({ fileName, bytes }: BudgetChunk) =>
  `${fileName} is ${bytes} bytes, over the ${FILE_BUDGET} byte budget for one file.`;

it('passes pages within their budgets, without code they only load later', async () => {
  const later = Array.from({ length: Math.ceil(SETTINGS_CODE / FILE_BUDGET) + 1 }, (_, index) =>
    chunk(`Later${index}`, FILE_BUDGET),
  );

  expect((await check(build(['assets/react.js'], later))).overages).toEqual([]);
});

it('names the page, its size, its budget and the new chunk that pushed it over', async () => {
  const added = chunk('Graph', 4_000_000);
  const { overages } = await check(build(['assets/react.js', 'assets/Graph.js'], [added]));
  const bytes = 10_000 + 15_000 + 1000 + added.bytes;

  expect(overages).toHaveLength(6);
  expect(overages).toContain(
    `/settings loads ${bytes} bytes of JavaScript besides icons first, over its ${SETTINGS_CODE} byte budget. Largest new chunk: Graph (${Math.round(added.bytes / 1024)} kB).`,
  );
  expect(overages.at(-1)).toBe(fileOverage(added));
});

it('names the shared chunk that grew most when nothing new arrived', async () => {
  const grown = chunk('react', 3_000_000);

  const { overages } = await check([
    chunk('main', 10_000, { isEntry: true, imports: ['assets/react.js'] }),
    grown,
    route('settings.tsx'),
  ]);

  expect(overages[0]).toMatch(/No new chunk over 20 kB; react grew most, by \d+ kB to 2930 kB\.$/);
});

it("counts a route's static imports only for the pages that load that route", async () => {
  const agenda = chunk('Agenda', 2_400_000);

  const { overages } = await check(
    build(['assets/react.js'], [route('_workspace.calendar.tsx', ['assets/Agenda.js']), agenda]),
  );

  expect(overages).toEqual([expect.stringMatching(/^\/calendar loads /), fileOverage(agenda)]);
  expect(overages[0]).toEndWith('Largest new chunk: Agenda (2344 kB).');
});

const ICONS = '/stage/project/node_modules/lucide-react/dist/esm/icons';

const icons = (name: string, bytes: number) =>
  chunk(name, bytes, {
    moduleIds: [`${ICONS}/house.js`, `${ICONS}/settings.js`],
  });

it('counts a chunk as icons only when every module in it is a lucide-react icon', async () => {
  const { summary } = await check([
    icons('icons', 500),
    chunk('mixed', 700, {
      moduleIds: [`${ICONS}/house.js`, '/stage/project/apps/app/src/web/Home.tsx'],
    }),
    chunk('lucide', 900, {
      moduleIds: ['/stage/project/node_modules/lucide-react/dist/esm/createLucideIcon.js'],
    }),
    chunk('empty', 1100, { moduleIds: [] }),
  ]);

  expect(summary.find((line) => line.startsWith('all icon chunks: '))).toStartWith(
    'all icon chunks: 500 of ',
  );
});

it("keeps icons out of a page's code bytes and holds them to the icon budget", async () => {
  const regrouped = icons('icons', SETTINGS_ICONS);
  const fits = await check(build(['assets/react.js', 'assets/icons.js'], [regrouped]));

  expect(fits.overages).toEqual([]);
  expect(fits.summary).toContain(
    `/settings: code ${10_000 + 15_000 + 1000} of ${SETTINGS_CODE} bytes, icons ${regrouped.bytes} of ${SETTINGS_ICONS} bytes`,
  );

  const grown = icons('icons', SETTINGS_ICONS + 1);

  expect((await check(build(['assets/react.js', 'assets/icons.js'], [grown]))).overages).toEqual([
    `/settings loads ${grown.bytes} bytes of icons first, over its ${SETTINGS_ICONS} byte icon budget.`,
  ]);
});

it('fails a build whose icon chunks add up past their budget, even ones loaded later', async () => {
  const all = icons('lucide-all', ALL_ICONS + 1);

  expect((await check(build(['assets/react.js'], [all]))).overages).toEqual([
    `The build's icon chunks add up to ${all.bytes} bytes, over their ${ALL_ICONS} byte budget.`,
  ]);
});

it('fails any one script over the budget for one file, loaded first or later, and only scripts', async () => {
  const { overages } = await check(
    [chunk('index', FILE_BUDGET + 1), chunk('later', FILE_BUDGET)],
    [{ fileName: 'assets/photo.png', bytes: FILE_BUDGET * 2 }],
  );

  expect(overages).toEqual([
    `assets/index.js is ${FILE_BUDGET + 1} bytes, over the ${FILE_BUDGET} byte budget for one file.`,
  ]);
});
