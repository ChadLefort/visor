// Runs only the browser tests a change reaches: `bun run test:browser:affected [base] [Playwright flags]`.
// A browser test opens fixture pages by URL rather than importing them, so Playwright's own
// `--only-changed` never sees a changed component. This follows both: what the test imports, the
// pages it or its helpers name, and what those pages import.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { createGraph } from './import-graph';
import { changedFiles } from './test-lanes';

const ROOT = join(import.meta.dir, '..');
const BASE = 'main';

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
  /^tooling\/(browser-affected|import-graph|playwright-shared)\.ts$/,
  /^packages\/testing\/src\/(browser-setup\.fixture|browser-builds\.fixture|isolation|isolation-preload)\.ts$/,
];

/** The changed files that every browser test depends on, which no import says. */
export const runsEveryBrowserTest = (files: readonly string[]) =>
  files.filter((file) => RUNS_EVERYTHING.some((pattern) => pattern.test(file)));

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
