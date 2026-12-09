// Runs only the browser tests a change reaches: `bun run test:browser:affected [base] [Playwright flags]`.
// A browser test opens fixture pages by URL rather than importing them, so Playwright's own
// `--only-changed` never sees a changed component. This follows both: what the test imports, the
// pages it or its helpers name, and what those pages import.
import { changedFiles, checkoutFiles, ROOT } from '../repo';
import { affectedBrowserTests, affectedOptions, runsEveryBrowserTest } from './browser-reach';

const playwright = (args: string[]) =>
  Bun.spawn([process.execPath, '--bun', 'playwright', 'test', ...args], {
    cwd: ROOT,
    stdio: ['inherit', 'inherit', 'inherit'],
  }).exited;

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

const tests = checkoutFiles(ROOT, ['*.browser.ts']);
const affected = affectedBrowserTests(ROOT, tests, changed);

console.log(
  `Changed files: ${changed.length}. Browser test files they reach: ${affected.length} of ${tests.length}.`,
);

if (affected.length === 0) process.exit(0);

process.exit(await playwright([...affected, '--pass-with-no-tests', ...flags]));
