// `bun run bench:shift`: every page the shift group measures, at every size, with a screenshot of
// its loading state and its loaded one, and a table of what moved and by how much.
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { closeBrowser } from './browser';
import { buildApp, root } from './build';
import { startDemo } from './demo';
import { withSignalCleanup } from './process';
import { seeded, settle } from './server';
import { measurePages } from './shift';
import { SHIFT_PAGES, SIZES, VISITS } from './shift-pages';
import { shiftReport } from './shift-report';

const USAGE = `Usage: bun run bench:shift [--origin url] [--out dir] [--pages names] [--sizes names] [--visits names]

  --origin  a demo already serving the production build; otherwise it builds and starts one
  --out     where the screenshots and shift.md go, apps/app/perf/shift by default
  --pages   page names, comma-separated, each matching a name or the start of one
  --sizes   ${SIZES.map(({ name }) => name).join(',')}
  --visits  ${VISITS.join(',')}`;

const fail = (message: string): never => {
  throw new Error(`${message}\n\n${USAGE}`);
};

const FLAGS = {
  origin: { type: 'string' },
  out: { type: 'string', default: join(root, 'perf/shift') },
  pages: { type: 'string' },
  sizes: { type: 'string' },
  visits: { type: 'string' },
} as const;

const readFlags = (args: string[]) => {
  try {
    return parseArgs({ args, options: FLAGS }).values;
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
};

const parseFlags = (args: string[]) => {
  const { origin, out, pages, sizes, visits } = readFlags(args);

  return {
    origin: origin === undefined ? undefined : new URL(origin).origin,
    out: resolve(out),
    pages: pages?.split(','),
    sizes: sizes?.split(','),
    visits: visits?.split(','),
  };
};

const named = ({ name }: { name: string }) => name;

const choose = <T>(all: readonly T[], names: string[] | undefined, nameOf: (item: T) => string) => {
  if (!names) return all;

  const chosen = all.filter((item) => names.some((wanted) => nameOf(item).startsWith(wanted)));

  return chosen.length ? chosen : fail(`Nothing matches ${names.join(',')}.`);
};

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
