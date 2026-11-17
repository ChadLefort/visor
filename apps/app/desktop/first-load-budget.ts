import type { Plugin } from 'vite';

import { PAGES } from '../src/build/bench/build';

/** One emitted JavaScript chunk, as the client build hands it over. */
export type BudgetChunk = {
  fileName: string;
  name: string;
  isEntry: boolean;
  facadeModuleId: string | null;
  imports: string[];
  bytes: number;
};

/**
 * Each main page's first-load JavaScript, its entry and route files with everything they import
 * statically, in bytes as the bench's `bundle: <page> js` counts them, a few percent over what the
 * page loaded when the budget was last set. Raise a budget only for code the page needs before it
 * renders; anything else can load later.
 */
export const FIRST_LOAD_BUDGETS: Record<string, number> = {
  '/chat': 2_117_000,
  '/development/$key': 2_117_000,
  '/calendar': 2_335_000,
  '/settings': 1_512_000,
  '/code': 2_935_000,
} satisfies Record<keyof typeof PAGES, number>;

// Every chunk of 20 kB or more a page loads first, as last measured, so a failure can name the one
// that's new or grew most. The client's entry is `index`.
export const BUDGETED_CHUNKS: Record<string, number> = {
  index: 460_867,
  codemirror: 421_518,
  'react-aria': 327_800,
  react: 219_498,
  _workspace: 207_372,
  'tree-css': 202_616,
  'react-aria-intl': 167_258,
  'tanstack-router': 113_331,
  'react-aria-dates': 106_849,
  'react-aria-components': 103_380,
  '_workspace.code': 89_704,
  Lifecycle: 45_828,
  '_workspace.calendar': 45_403,
  iconResolver: 44_637,
  'tanstack-query': 40_213,
  CodeFinder: 36_625,
  SidePane: 27_631,
  dates: 26_924,
  PiForkButton: 26_699,
  'test-commands': 23_289,
  BrandIcons: 21_344,
  SettingsPage: 20_290,
};

const LARGE = 20_000;

const isRoute = (chunk: BudgetChunk, routes: string[]) =>
  routes.some((file) => {
    const id = chunk.facadeModuleId?.split('?')[0] ?? '';

    return id.endsWith(`/src/routes/${file}`);
  });

// Every chunk the page's entry and route chunks import statically, themselves included.
const firstLoad = (chunks: BudgetChunk[], routes: string[]) => {
  const byFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const seen = new Set<BudgetChunk>();
  const pending = chunks.filter((chunk) => chunk.isEntry || isRoute(chunk, routes));

  for (let chunk = pending.pop(); chunk; chunk = pending.pop()) {
    if (seen.has(chunk)) continue;

    seen.add(chunk);

    for (const file of chunk.imports) {
      const imported = byFile.get(file);

      if (imported) pending.push(imported);
    }
  }

  return [...seen];
};

const kilobytes = (bytes: number) => `${Math.round(bytes / 1024)} kB`;

// The largest chunk the page didn't load when its budget was set, or else the one that grew most.
const culprit = (loaded: BudgetChunk[]) => {
  const fresh = loaded
    .filter((chunk) => chunk.bytes >= LARGE && BUDGETED_CHUNKS[chunk.name] === undefined)
    .toSorted((a, b) => b.bytes - a.bytes)[0];

  if (fresh) return `Largest new chunk: ${fresh.name} (${kilobytes(fresh.bytes)}).`;

  const grown = loaded
    .map((chunk) => ({ chunk, growth: chunk.bytes - (BUDGETED_CHUNKS[chunk.name] ?? chunk.bytes) }))
    .toSorted((a, b) => b.growth - a.growth)[0];

  return grown && grown.growth > 0
    ? `No new chunk over ${kilobytes(LARGE)}; ${grown.chunk.name} grew most, by ${kilobytes(grown.growth)} to ${kilobytes(grown.chunk.bytes)}.`
    : `No new chunk over ${kilobytes(LARGE)} and none grew; smaller chunks added up.`;
};

/** A message for each main page whose first-load JavaScript is over its budget. */
export const firstLoadOverages = (chunks: BudgetChunk[]) =>
  Object.entries(PAGES).flatMap(([page, { routes }]) => {
    const loaded = firstLoad(chunks, routes);
    const bytes = loaded.reduce((sum, chunk) => sum + chunk.bytes, 0);
    const budget = FIRST_LOAD_BUDGETS[page];

    return bytes > budget
      ? [
          `${page} loads ${bytes} bytes of JavaScript first, over its ${budget} byte budget. ${culprit(loaded)}`,
        ]
      : [];
  });

/** Fails a client build with a page over its budget, as staging the desktop app does. */
export const firstLoadBudget = (): Plugin => ({
  name: 'visor-desktop-first-load-budget',
  enforce: 'post',
  applyToEnvironment: (environment) => environment.config.consumer === 'client',
  // Once written, so the code is what each page downloads.
  writeBundle(_options, bundle) {
    const overages = firstLoadOverages(
      Object.values(bundle).flatMap((item) =>
        item.type === 'chunk' ? [{ ...item, bytes: Buffer.byteLength(item.code) }] : [],
      ),
    );

    if (overages.length) throw new Error(overages.join('\n'));
  },
});
