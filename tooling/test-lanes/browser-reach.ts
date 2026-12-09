import { BASE } from '../repo';
import { changeReach, UNIMPORTED } from './import-graph';

const BUILT_APPS = [/^apps\/site\//, /^apps\/frame\//];

const RUNS_EVERYTHING = [...UNIMPORTED, /^tooling\/test-lanes\/browser-(affected|reach)\.ts$/];

// oxlint-disable-next-line visor/comments -- Playwright's config names its setup projects by path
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

export const affectedOptions = (argv: readonly string[]) =>
  argv[0] && !argv[0].startsWith('-')
    ? { base: argv[0], flags: argv.slice(1) }
    : { base: BASE, flags: [...argv] };
