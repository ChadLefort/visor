// Runs only the browser tests a change reaches: `bun run test:browser:affected [base] [Playwright flags]`.
// A browser test opens fixture pages by URL rather than importing them, so Playwright's own
// `--only-changed` never sees a changed component. This follows both: what the test imports, the
// pages it or its helpers name, and what those pages import.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { changedFiles } from './test-lanes';

const ROOT = join(import.meta.dir, '..');
const BASE = 'main';

const CODE = /\.(?:[cm]?tsx?|[cm]?jsx?)$/;

// A file named as a URL beside the one naming it: a fixture page a test opens, as the browser
// tests' setup finds the pages to build, or a worker.
const BESIDE = /new URL\(\s*['"](\.{1,2}\/[^'"]+)['"],\s*import\.meta\.url\s*\)/g;
const CSS_IMPORT = /@import\s+(?:url\()?['"]([^'"]+)['"]/g;

/**
 * Tests of an app the run builds whole before any test, the site and the frame, open that build
 * rather than a fixture page. Anything in the app or in a package it's built from reaches them.
 */
const BUILT_APPS = ['apps/site/', 'apps/frame/'];

/**
 * Files every browser test depends on without importing them: the installed dependencies, the
 * configs Bun, TypeScript and Playwright read, this script, and what the run sets up before any
 * test. A change to one of these runs every browser test.
 */
const RUNS_EVERYTHING = [
  /^bun\.lock$/,
  /(^|\/)bunfig\.toml$/,
  /(^|\/)tsconfig[^/]*\.json$/,
  /^playwright\.config\.ts$/,
  /^tooling\/(browser-affected|playwright-shared)\.ts$/,
  /^packages\/testing\/src\/(browser-setup\.fixture|browser-builds\.fixture|isolation|isolation-preload)\.ts$/,
];

/** The changed files that every browser test depends on, which no import says. */
export const runsEveryBrowserTest = (files: readonly string[]) =>
  files.filter((file) => RUNS_EVERYTHING.some((pattern) => pattern.test(file)));

// A page's stand-ins for what only Vite knows sit beside it, and are built into it.
const standIns = (file: string) =>
  /\.fixture\.tsx?$/.test(file)
    ? file.replace(/\.fixture\.tsx?$/, '.plugins.fixture.ts')
    : undefined;

const loaderOf = (file: string) => (/\.[cm]?[jt]sx$/.test(file) ? 'tsx' : 'ts');

const named = (file: string, source: string) => {
  if (file.endsWith('.css')) return Array.from(source.matchAll(CSS_IMPORT), (match) => match[1]);

  if (!CODE.test(file)) return [];

  try {
    return [
      ...new Bun.Transpiler({ loader: loaderOf(file) }).scanImports(source).map(({ path }) => path),
      ...Array.from(source.matchAll(BESIDE), (match) => match[1]),
    ];
  } catch {
    // A file Bun can't read as code names nothing this can follow.
    return [];
  }
};

// The repository's own file a name leads to; a package from node_modules isn't one.
const resolve = (root: string, name: string, folder: string) => {
  try {
    const found = Bun.resolveSync(name.replace(/\?.*$/, ''), folder);

    return found.startsWith(`${root}/`) && !found.includes('/node_modules/') ? found : undefined;
  } catch {
    return undefined;
  }
};

/** Reads which of the repository's files each file imports or opens as a page, once per file. */
export const createGraph = (root: string) => {
  const known = new Map<string, string[]>();

  const references = (file: string) => {
    const seen = known.get(file);

    if (seen) return seen;

    const found = existsSync(file)
      ? [...named(file, readFileSync(file, 'utf8')), standIns(file)].flatMap((name) => {
          const target = name ? resolve(root, name, dirname(file)) : undefined;

          return target ? [target] : [];
        })
      : [];

    known.set(file, found);

    return found;
  };

  /** Whether `entry`, or anything it reaches, is one of `changed`. */
  const reaches = (entry: string, changed: ReadonlySet<string>) => {
    const visited = new Set<string>();
    const queue = [entry];

    for (let file = queue.pop(); file; file = queue.pop()) {
      if (changed.has(file)) return true;

      if (visited.has(file)) continue;

      visited.add(file);
      queue.push(...references(file));
    }

    return false;
  };

  return { reaches };
};

/** The tests among `tests` that `changed` reaches, all paths relative to `root`. */
export const affectedBrowserTests = (
  root: string,
  tests: readonly string[],
  changed: readonly string[],
) => {
  const { reaches } = createGraph(root);
  const absolute = new Set(changed.map((file) => join(root, file)));
  const packages = changed.some((file) => file.startsWith('packages/'));

  return tests.filter((test) => {
    const app = BUILT_APPS.find((folder) => test.startsWith(folder));

    if (app && (packages || changed.some((file) => file.startsWith(app)))) return true;

    return reaches(join(root, test), absolute);
  });
};

const browserTests = () =>
  Bun.spawnSync(
    [
      'git',
      '-C',
      ROOT,
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      '*.browser.ts',
    ],
    { stdout: 'pipe' },
  )
    .stdout.toString()
    .split('\n')
    .filter((file) => file && existsSync(join(ROOT, file)));

/** The branch or commit to compare against, `main` unless named first, and Playwright's own flags. */
export const affectedOptions = (argv: readonly string[]) =>
  argv[0] && !argv[0].startsWith('-')
    ? { base: argv[0], flags: argv.slice(1) }
    : { base: BASE, flags: [...argv] };

const playwright = (args: string[]) =>
  Bun.spawn([process.execPath, '--bun', 'playwright', 'test', ...args], {
    cwd: ROOT,
    stdio: ['inherit', 'inherit', 'inherit'],
  }).exited;

if (import.meta.main) {
  const { base, flags } = affectedOptions(process.argv.slice(2));
  const changed = changedFiles(ROOT, base);

  if (!changed) {
    console.error(`Git could not compare the checkout with ${base}.`);
    process.exit(2);
  }

  const everything = runsEveryBrowserTest(changed);

  if (everything.length) {
    console.log(`Every browser test depends on ${everything.join(', ')}, so all of them run.`);
    process.exit(await playwright(flags));
  }

  const tests = browserTests();
  const affected = affectedBrowserTests(ROOT, tests, changed);

  console.log(
    `Changed files: ${changed.length}. Browser test files they reach: ${affected.length} of ${tests.length}.`,
  );

  if (affected.length === 0) process.exit(0);

  // One job's share of a few files can be none of them.
  process.exit(await playwright([...affected, '--pass-with-no-tests', ...flags]));
}
