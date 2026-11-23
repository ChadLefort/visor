import type { Plugin } from 'vite';

import { PAGES } from '../src/build/bench/build';

/** One emitted JavaScript chunk, as the client build hands it over. */
export type BudgetChunk = {
  fileName: string;
  name: string;
  isEntry: boolean;
  facadeModuleId: string | null;
  imports: string[];
  /** The modules bundled into the chunk, from Rolldown's output. */
  moduleIds: string[];
  bytes: number;
};

/**
 * Each main page's first-load JavaScript, its entry and route files with everything they import
 * statically, in bytes. Icon chunks are counted apart from the rest: the build regroups small
 * lucide-react icon chunks whenever any page starts using an icon, which moves a few kB of icons
 * onto pages that didn't change. So `code` caps everything but icons, about 2% over what the
 * page loaded when the budget was last set, room for ordinary features but not for a library, and `icons` caps the page's icon chunks with room for
 * that regrouping: 16 kB over what the page loaded, since one page's three new icons once moved
 * 14 kB onto /chat. All icon chunks together are capped too, so a large import still fails.
 * Raise a budget only for code the page needs before it renders; anything else can
 * load later.
 */
export const FIRST_LOAD_BUDGETS: Record<string, { code: number; icons: number }> = {
  // 3 kB more for the conversation's panel's tabs, Details beside Changes and History, and for
  // Code's sidebar knowing which Git tabs list files of their own.
  '/chat': { code: 2_113_000, icons: 64_000 },
  '/development/$key': { code: 2_113_000, icons: 64_000 },
  '/calendar': { code: 2_299_000, icons: 71_000 },
  // 1.2 kB more for the hosted Git pages' route, which every page's route tree carries, and 1.8 kB
  // for the open section's title and Browser's own bones, which show before Settings loads.
  '/settings': { code: 1_537_000, icons: 19_000 },
  '/code': { code: 2_918_000, icons: 71_000 },
} satisfies Record<keyof typeof PAGES, { code: number; icons: number }>;

/** Every icon chunk in the build together, loaded first or later: 16 kB over today's, as a page's is. */
export const ICON_CHUNKS_BUDGET = 75_000;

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
    .map((chunk) => ({
      chunk,
      growth: chunk.bytes - (BUDGETED_CHUNKS[chunk.name] ?? chunk.bytes),
    }))
    .toSorted((a, b) => b.growth - a.growth)[0];

  return grown && grown.growth > 0
    ? `No new chunk over ${kilobytes(LARGE)}; ${grown.chunk.name} grew most, by ${kilobytes(grown.growth)} to ${kilobytes(grown.chunk.bytes)}.`
    : `No new chunk over ${kilobytes(LARGE)} and none grew; smaller chunks added up.`;
};

const ICON_MODULE = /\/node_modules\/lucide-react\/dist\/esm\/icons\//;

/** A chunk of lucide-react icons and nothing else; a chunk with any other module is code. */
export const isIconChunk = (chunk: BudgetChunk) =>
  chunk.moduleIds.length > 0 && chunk.moduleIds.every((id) => ICON_MODULE.test(id));

const sum = (chunks: BudgetChunk[]) => chunks.reduce((total, chunk) => total + chunk.bytes, 0);

/** Each main page's first-load code and icon bytes, against their budgets. */
const firstLoadSizes = (chunks: BudgetChunk[]) =>
  Object.entries(PAGES).map(([page, { routes }]) => {
    const loaded = firstLoad(chunks, routes);
    const code = loaded.filter((chunk) => !isIconChunk(chunk));

    return {
      page,
      code,
      codeBytes: sum(code),
      iconBytes: sum(loaded.filter(isIconChunk)),
      budget: FIRST_LOAD_BUDGETS[page],
    };
  });

/** One line a page: its code and icon bytes against their budgets, and the build's icons. */
export const firstLoadSummary = (chunks: BudgetChunk[]) => [
  ...firstLoadSizes(chunks).map(
    ({ page, codeBytes, iconBytes, budget }) =>
      `${page}: code ${codeBytes} of ${budget.code} bytes, icons ${iconBytes} of ${budget.icons} bytes`,
  ),
  `all icon chunks: ${sum(chunks.filter(isIconChunk))} of ${ICON_CHUNKS_BUDGET} bytes`,
];

/** A message for each budget a build passes: a page's code, a page's icons or all icons. */
export const firstLoadOverages = (chunks: BudgetChunk[]) => {
  const pages = firstLoadSizes(chunks).flatMap(({ page, code, codeBytes, iconBytes, budget }) => [
    ...(codeBytes > budget.code
      ? [
          `${page} loads ${codeBytes} bytes of JavaScript besides icons first, over its ${budget.code} byte budget. ${culprit(code)}`,
        ]
      : []),
    ...(iconBytes > budget.icons
      ? [
          `${page} loads ${iconBytes} bytes of icons first, over its ${budget.icons} byte icon budget.`,
        ]
      : []),
  ]);

  const icons = sum(chunks.filter(isIconChunk));

  return icons > ICON_CHUNKS_BUDGET
    ? [
        ...pages,
        `The build's icon chunks add up to ${icons} bytes, over their ${ICON_CHUNKS_BUDGET} byte budget.`,
      ]
    : pages;
};

/** The most any one JavaScript file the client ships may weigh, loaded first or later. */
export const FILE_BUDGET = 500_000;

type BuiltFile = { fileName: string; bytes: number };

/** A message for each JavaScript file over the one-file budget, a chunk or an emitted script. */
export const fileOverages = (files: BuiltFile[]) =>
  files
    .filter(({ fileName, bytes }) => fileName.endsWith('.js') && bytes > FILE_BUDGET)
    .map(
      ({ fileName, bytes }) =>
        `${fileName} is ${bytes} bytes, over the ${FILE_BUDGET} byte budget for one file.`,
    );

const largestFile = (files: BuiltFile[]) => {
  const largest = files
    .filter(({ fileName }) => fileName.endsWith('.js'))
    .toSorted((a, b) => b.bytes - a.bytes)[0];

  return largest
    ? [`largest file: ${largest.fileName} at ${largest.bytes} of ${FILE_BUDGET} bytes`]
    : [];
};

/**
 * Fails a client build with a page over its budget, or one file over the budget for any file, as
 * staging the desktop app does.
 */
export const firstLoadBudget = (): Plugin => ({
  name: 'visor-desktop-first-load-budget',
  enforce: 'post',
  applyToEnvironment: (environment) => environment.config.consumer === 'client',
  // Once written, so the code is what each page downloads.
  writeBundle(_options, bundle) {
    const chunks = Object.values(bundle).flatMap((item) =>
      item.type === 'chunk' ? [{ ...item, bytes: Buffer.byteLength(item.code) }] : [],
    );

    const files = Object.values(bundle).map((item) => ({
      fileName: item.fileName,
      bytes: Buffer.byteLength(item.type === 'chunk' ? item.code : item.source),
    }));

    const overages = [...firstLoadOverages(chunks), ...fileOverages(files)];

    console.info(
      `First-load JavaScript:\n${[...firstLoadSummary(chunks), ...largestFile(files)].join('\n')}`,
    );

    if (overages.length) throw new Error(overages.join('\n'));
  },
});
