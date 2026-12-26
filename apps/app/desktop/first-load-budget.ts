import type { Plugin } from 'vite';

import { firstLoadChunks, PAGES } from '../src/build/bench/pages';

type BudgetChunk = {
  fileName: string;
  name: string;
  isEntry: boolean;
  facadeModuleId: string | null;
  imports: string[];
  moduleIds: string[];
  bytes: number;
};

// oxlint-disable-next-line visor/comments -- the bundler moves icon chunks between pages that didn't change
/**
 * Each main page's first-load JavaScript, its entry and route files with everything they import
 * statically, in bytes. Icon chunks are counted apart from the rest: the build regroups small
 * lucide-react icon chunks whenever any page starts using an icon, which moves a few kB of icons
 * onto pages that didn't change. So `code` caps everything but icons, about 2% over what the
 * page loaded when the budget was last set, room for ordinary features but not for a library, and
 * `icons` caps the page's icon chunks about 1 kB over the most a regrouping has put on the page,
 * since one page's three new icons once moved 14 kB onto /chat. All icon chunks together are
 * capped too, so a large import still fails.
 * Raise a budget only for code the page needs before it renders; anything else can
 * load later.
 */
const FIRST_LOAD_BUDGETS: Record<string, { code: number; icons: number }> = {
  '/chat': { code: 2_066_000, icons: 66_000 },
  '/work/$key': { code: 2_066_000, icons: 66_000 },
  '/calendar': { code: 2_301_500, icons: 71_000 },
  '/settings': { code: 1_580_000, icons: 45_000 },
  '/code': { code: 2_918_000, icons: 72_000 },
} satisfies Record<keyof typeof PAGES, { code: number; icons: number }>;

const ICON_CHUNKS_BUDGET = 75_000;

// Every chunk of 20 kB or more a page loads first, as last measured, so a failure can name the one
// that's new or grew most. The client's entry is `index`.
const BUDGETED_CHUNKS: Record<string, number> = {
  index: 520_152,
  'react-aria': 325_923,
  'workspace-shell': 273_793,
  'tree-css': 229_667,
  react: 218_626,
  'tanstack-router': 112_710,
  'react-aria-components': 108_803,
  '_workspace.code': 100_483,
  'shell-and-others': 96_131,
  iconResolver: 57_945,
  'react-aria-dates': 53_537,
  '_workspace.calendar': 41_031,
  'tanstack-query': 40_747,
  'shell-and-settings': 32_545,
  dates: 26_899,
  SettingsPage: 26_223,
};

const LARGE = 20_000;

const firstLoad = (chunks: BudgetChunk[], routes: string[]) =>
  firstLoadChunks(
    Object.fromEntries(
      chunks.map((chunk) => [chunk.fileName, { ...chunk, src: chunk.facadeModuleId }]),
    ),
    routes,
  );

const kilobytes = (bytes: number) => `${Math.round(bytes / 1024)} kB`;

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

const ICON_MODULE = '/node_modules/lucide-react/dist/esm/icons/';

const isIconChunk = (chunk: BudgetChunk) =>
  chunk.moduleIds.length > 0 && chunk.moduleIds.every((id) => id.includes(ICON_MODULE));

const sum = (chunks: BudgetChunk[]) => chunks.reduce((total, chunk) => total + chunk.bytes, 0);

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

const firstLoadSummary = (chunks: BudgetChunk[]) => [
  ...firstLoadSizes(chunks).map(
    ({ page, codeBytes, iconBytes, budget }) =>
      `${page}: code ${codeBytes} of ${budget.code} bytes, icons ${iconBytes} of ${budget.icons} bytes`,
  ),
  `all icon chunks: ${sum(chunks.filter(isIconChunk))} of ${ICON_CHUNKS_BUDGET} bytes`,
];

const firstLoadOverages = (chunks: BudgetChunk[]) => {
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

export const FILE_BUDGET = 577_000;

type BuiltFile = { fileName: string; bytes: number };

const fileOverages = (files: BuiltFile[]) =>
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

export const firstLoadBudget = (): Plugin => ({
  name: 'visor-desktop-first-load-budget',
  enforce: 'post',
  applyToEnvironment: (environment) => environment.config.consumer === 'client',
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
