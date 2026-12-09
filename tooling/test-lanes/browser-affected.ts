// Runs only the browser tests a change reaches: `bun run test:browser:affected [base] [Playwright flags]`.
// A browser test opens fixture pages by URL rather than importing them, so Playwright's own
// `--only-changed` never sees a changed component. This follows both: what the test imports, the
// pages it or its helpers name, and what those pages import.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { BASE, changedFiles, git, ROOT } from '../repo';
import { changeReach, UNIMPORTED } from './import-graph';

const BUILT_APPS = [/^apps\/site\//, /^apps\/frame\//];

const RUNS_EVERYTHING = [...UNIMPORTED, /^tooling\/test-lanes\/browser-affected\.ts$/];

// oxlint-disable-next-line visor/comments -- Playwright's config names its globalSetup by path
// Playwright loads these before any test, and the config names the setup by path, not by import.
const LOADED_FIRST = [
  'playwright.config.ts',
  'packages/testing/src/browser/browser-setup.fixture.ts',
];

export const runsEveryBrowserTest = (root: string, files: readonly string[]) => [
  ...files.filter((file) => RUNS_EVERYTHING.some((pattern) => pattern.test(file))),
  ...LOADED_FIRST.filter(changeReach(root, files).reaches),
];

export const affectedBrowserTests = (
  root: string,
  tests: readonly string[],
  changed: readonly string[],
) => {
  const { reaches, builds } = changeReach(root, changed);

  return tests.filter((test) => {
    const app = BUILT_APPS.find((directory) => directory.test(test));

    return (app && builds(app)) || reaches(test);
  });
};

const browserTests = () =>
  (
    git(ROOT, ['ls-files', '--cached', '--others', '--exclude-standard', '--', '*.browser.ts']) ??
    ''
  )
    .split('\n')
    .filter((file) => file && existsSync(join(ROOT, file)));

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

  const everything = runsEveryBrowserTest(ROOT, changed);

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

  process.exit(await playwright([...affected, '--pass-with-no-tests', ...flags]));
}
