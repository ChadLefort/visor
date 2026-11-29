// `bun run bench:shift`: every page the shift group measures, at every size, with a screenshot of
// its loading state and its loaded one, and a table of what moved and by how much.
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { closeBrowser } from './browser';
import { buildApp, root } from './build';
import { startDemo } from './demo';
import { withSignalCleanup } from './process';
import { seeded, settle } from './server';
import { largestMove, measurePages, outOfPlace, screenshotPath } from './shift';
import type { Box, PageShift } from './shift';
import { SHIFT_PAGES, SIZES, VISITS } from './shift-pages';

const USAGE = `Usage: bun run bench:shift [--origin url] [--out dir] [--pages names] [--sizes names] [--visits names]

  --origin  a demo already serving the production build; otherwise it builds and starts one
  --out     where the screenshots and shift.md go, apps/app/perf/shift by default
  --pages   page names, comma-separated, each matching a name or the start of one
  --sizes   ${SIZES.map(({ name }) => name).join(',')}
  --visits  ${VISITS.join(',')}`;

const fail = (message: string): never => {
  throw new Error(`${message}\n\n${USAGE}`);
};

const parseFlags = (args: string[]) => {
  const flags: {
    origin?: string;
    out: string;
    pages?: string[];
    sizes?: string[];
    visits?: string[];
  } = {
    out: join(root, 'perf/shift'),
  };

  for (let index = 0; index < args.length; index += 2) {
    const [flag, value] = [args[index], args[index + 1]];

    if (value === undefined || value.startsWith('--')) fail(`${flag} needs a value.`);
    else if (flag === '--origin') flags.origin = new URL(value).origin;
    else if (flag === '--out') flags.out = resolve(value);
    else if (flag === '--pages') flags.pages = value.split(',');
    else if (flag === '--sizes') flags.sizes = value.split(',');
    else if (flag === '--visits') flags.visits = value.split(',');
    else fail(`Unknown option ${flag}.`);
  }

  return flags;
};

const named = ({ name }: { name: string }) => name;

const choose = <T>(all: readonly T[], names: string[] | undefined, nameOf: (item: T) => string) => {
  if (!names) return all;

  const chosen = all.filter((item) => names.some((wanted) => nameOf(item).startsWith(wanted)));

  return chosen.length ? chosen : fail(`Nothing matches ${names.join(',')}.`);
};

const show = (box: Box | null | undefined) =>
  box ? `${box.left}, ${box.top}, ${box.width}×${box.height}` : '-';

const delta = (loading: Box | null | undefined, loaded: Box | null | undefined) => {
  if (!loaded) return loading ? 'gone' : '';

  if (!loading) return 'appeared';

  const moved = [loaded.left - loading.left, loaded.top - loading.top];
  const grew = [loaded.width - loading.width, loaded.height - loading.height];

  return [
    moved.some(Boolean) ? `moved ${moved.join(', ')}` : '',
    grew.some(Boolean) ? `grew ${grew.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('; ');
};

const rowsOf = ({ loading, loaded }: PageShift) =>
  loading.rows === null ? '' : `${loading.rows} → ${loaded.rows}`;

const sources = ({ shifts }: PageShift) =>
  shifts
    .toSorted((a, b) => b.value - a.value)
    .slice(0, 3)
    .filter(({ value }) => value >= 0.001)
    .map(({ value, sources: moved }) => `${value.toFixed(3)} ${moved.slice(0, 3).join(' ')}`)
    .join('<br>');

const moves = (result: PageShift) =>
  Object.keys(result.loaded.boxes)
    .filter((name) => outOfPlace(result.loading.boxes[name], result.loaded.boxes[name]))
    .map((name) => `${name} (${delta(result.loading.boxes[name], result.loaded.boxes[name])})`)
    .join('<br>');

const summary = (results: PageShift[]) => [
  '| page | size | visit | layout shift | while loading | largest move | bones | rows | out of place | largest shifts |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ...results.map(
    (result) =>
      `| ${[
        result.page,
        result.size,
        result.visit,
        result.total.toFixed(3),
        result.whileLoading.toFixed(3),
        `${largestMove(result)} px`,
        `${result.loading.bones}${result.unsettled ? ` (${result.loaded.bones} left)` : ''}`,
        rowsOf(result),
        moves(result),
        sources(result),
      ].join(' | ')} |`,
  ),
];

const detail = (result: PageShift, out: string) => [
  `### ${result.page}, ${result.size}, ${result.visit} visit`,
  '',
  `${result.url.replace(/^https?:\/\/[^/]+/, '')}: [loading](${screenshotPath('.', result.page, result.size, result.visit, 'loading')}), [loaded](${screenshotPath('.', result.page, result.size, result.visit, 'loaded')}) in ${out}`,
  '',
  '| part | loading | loaded | change |',
  '| --- | --- | --- | --- |',
  ...Object.keys(result.loaded.boxes)
    .filter((name) => result.loading.boxes[name] || result.loaded.boxes[name])
    .map(
      (name) =>
        `| ${name} | ${show(result.loading.boxes[name])} | ${show(result.loaded.boxes[name])} | ${delta(result.loading.boxes[name], result.loaded.boxes[name])} |`,
    ),
  '',
];

export const shiftReport = (results: PageShift[], missing: string[], out: string) =>
  [
    '# Layout shift by page',
    '',
    'Each page opens with its data held back, then gets it all at once: on a first visit with empty storage, and on a return visit after one visit with nothing held, in the same browser, so what the app remembered is there. Layout shift is Chrome’s score from first paint until the page settled; "while loading" is the part before the data arrived. Chrome doesn’t count content that replaces a skeleton as a shift, so largest move is the furthest a named part in sight moved, in CSS pixels. Bones counts the skeleton’s bones and busy regions; rows counts the skeleton’s rows against the content’s. Out of place lists each named part that moved, resized, or only showed once loaded (left, top, width, height in CSS pixels).',
    '',
    ...(missing.length ? [`The demo had nothing to show for: ${missing.join(', ')}.`, ''] : []),
    ...summary(results),
    '',
    '## Every part',
    '',
    ...results.flatMap((result) => detail(result, out)),
  ].join('\n');

const audit = async (origin: string, flags: ReturnType<typeof parseFlags>) => {
  const { results, missing } = await measurePages(origin, {
    pages: choose(SHIFT_PAGES, flags.pages, named),
    sizes: choose(SIZES, flags.sizes, named),
    visits: choose(VISITS, flags.visits, (visit) => visit),
    screenshots: flags.out,
    progress: console.error,
  });

  await Bun.write(join(flags.out, 'shift.md'), `${shiftReport(results, missing, flags.out)}\n`);
  await Bun.write(join(flags.out, 'shift.json'), `${JSON.stringify(results, null, 2)}\n`);
  console.log(join(flags.out, 'shift.md'));
};

if (import.meta.main) {
  await withSignalCleanup(async () => {
    const flags = parseFlags(process.argv.slice(2));

    await mkdir(flags.out, { recursive: true });

    try {
      if (flags.origin) return await audit(flags.origin, flags);

      await buildApp();

      const log: string[] = [];
      const demo = await startDemo(log);

      try {
        await seeded(demo.origin);
        await settle(demo.origin);
        await audit(demo.origin, flags);
      } finally {
        await demo.stop();
      }
    } finally {
      await closeBrowser();
    }
  }).catch((error: unknown) => {
    console.error(`bench:shift: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  });
}
