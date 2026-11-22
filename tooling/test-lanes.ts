import { readFileSync } from 'node:fs';

import * as z from 'zod';

import { changeReach, namedBeside, UNIMPORTED } from './import-graph';
import { BASE, changedFiles, ROOT } from './repo';
import { IOS } from './xcode';

/**
 * Tests that start a whole backend, Vite, a model runtime or app in a process of their own. Each needs seconds of CPU
 * before it can answer, which other workers beside it starve past any fair timeout, so they run
 * after the rest with few workers of their own. End-to-end tests of a native library, like FFF's watcher,
 * run here too, so what they hold for the process can't reach other files.
 */
export const HEAVY_TESTS = [
  'apps/app/desktop/first-load-budget.build.test.ts',
  'apps/app/src/build/auth-startup.test.ts',
  'apps/app/src/dev-server.test.ts',
  'apps/app/src/lib/runtime.backend.test.ts',
  'apps/app/src/lib/runtime.server.test.ts',
  'apps/app/src/lib/runtime.web-launch.test.ts',
  'apps/app/src/server/code/search/fff-watch.test.ts',
  'apps/app/src/server/models/discovery.test.ts',
  'apps/app/src/server/models/settings/global-settings-file.test.ts',
  'apps/frame/build/bundle.test.ts',
];

const BunfigSchema = z.object({ test: z.object({ pathIgnorePatterns: z.array(z.string()) }) });

/**
 * What bunfig.toml keeps out of every run, like other agents' checkouts. An ignore pattern on the
 * command line replaces these rather than adding to them, so the main lane passes them again.
 */
export const BUNFIG_IGNORED = BunfigSchema.parse(
  Bun.TOML.parse(readFileSync(new URL('../bunfig.toml', import.meta.url), 'utf8')),
).test.pathIgnorePatterns;

// Never more than the main lane, so `--parallel=1` runs everything one file at a time.
const HEAVY_PARALLEL = 2;
const TEST_FOLDERS = ['apps', 'packages', 'tooling'];

/**
 * Test files that ask for a DOM of their own with a `@vitest-environment happy-dom` comment: the
 * in-process component tests. They run in a lane of their own with the React Compiler, as the app
 * ships, since the flag applies to every module a process loads.
 */
export const componentTests = async (root: string) => {
  const files: string[] = [];
  const glob = new Bun.Glob(`{${TEST_FOLDERS.join(',')}}/**/*.test.{ts,tsx}`);

  for await (const file of glob.scan({ cwd: root })) {
    if (file.includes('node_modules/') || file.includes('/dist/')) continue;

    const head = await Bun.file(`${root}/${file}`).slice(0, 300).text();

    if (/@vitest-environment\s+happy-dom/.test(head)) files.push(file);
  }

  return files.sort();
};

const TIMINGS = '--timings=tooling/test-timings.json';

/** A run of `bun test` with `args`, or of the package script `script` in place of it. */
type Lane = { name: string; args: string[]; script?: string };

/**
 * The main lane at `parallel` without the heavy or component tests, then the component tests
 * compiled, then the heavy lane with `heavy`, every heavy test unless told, each with `flags`.
 */
export const testLanes = (
  parallel: number,
  flags: readonly string[],
  components: readonly string[] = [],
  heavy: readonly string[] = HEAVY_TESTS,
): Lane[] => [
  {
    name: 'main',
    args: [
      `--parallel=${parallel}`,
      TIMINGS,
      ...[...BUNFIG_IGNORED, ...HEAVY_TESTS, ...components].map(
        (pattern) => `--path-ignore-patterns=${pattern}`,
      ),
      ...flags,
    ],
  },
  // Without files, `bun test` would run everything.
  ...(components.length
    ? [
        {
          name: 'components',
          args: [
            `--parallel=${parallel}`,
            TIMINGS,
            '--react-compiler',
            ...flags,
            ...components.map((file) => `./${file}`),
          ],
        },
      ]
    : []),
  ...(heavy.length
    ? [
        {
          name: 'heavy',
          args: [
            `--parallel=${Math.min(parallel, HEAVY_PARALLEL)}`,
            TIMINGS,
            ...flags,
            ...heavy.map((file) => `./${file}`),
          ],
        },
      ]
    : []),
];

/**
 * Files every test depends on without importing them: those of every affected run, this script,
 * and what the preload loads before each file. `--changed` follows imports alone, so a change to
 * one of these runs everything.
 */
const RUNS_EVERYTHING = [
  ...UNIMPORTED,
  /^tooling\/test-lanes\.ts$/,
  /^apps\/app\/src\/test-setup\.ts$/,
  /^packages\/testing\/src\/isolation(-preload)?\.ts$/,
];

/**
 * The frame app's Kotlin unit tests, which Gradle runs rather than Bun. They read only the Android
 * project, so a change that leaves it alone doesn't run them.
 */
const KOTLIN = /^apps\/frame\/(android\/|build\/kotlin-tests\.ts$)/;

export const kotlinLane = (files: readonly string[]): Lane[] =>
  files.some((file) => KOTLIN.test(file))
    ? [{ name: 'kotlin', args: [], script: 'frame:test:kotlin' }]
    : [];

/**
 * The iPhone app's Swift tests, which Swift runs rather than Bun. They read the app, its tooling and
 * the fixtures it shares with the TypeScript tests, so other changes don't run them.
 */
const SWIFT_SOURCES = new Set([
  'tooling/swift.ts',
  'tooling/xcode.ts',
  'tooling/ios-contract.ts',
  'packages/shared/src/snapshot-patch.fixtures.json',
  'packages/shared/src/cron-schedule.fixtures.json',
  'packages/shared/src/uploads.fixtures.json',
  'packages/shared/src/home-grid.fixtures.json',
  'packages/editor/src/tree/file-tree.fixtures.json',
  'apps/app/src/web/todos/todo-groups.fixtures.json',
  'apps/app/src/web/conversation/tools/tool-batches.fixtures.json',
  'apps/app/src/web/conversation/presentation.fixtures.json',
  'apps/app/src/web/jira/reachable.fixtures.json',
  'apps/app/src/web/link-picker/link-picker.fixtures.json',
  'apps/app/src/web/code/phone-comments.fixtures.json',
  'apps/app/src/server/push/activities.fixtures.json',
]);

export const swiftLane = (files: readonly string[]): Lane[] =>
  files.some((file) => file.startsWith(`${IOS}/`) || SWIFT_SOURCES.has(file))
    ? [{ name: 'swift', args: [], script: 'test:swift' }]
    : [];

/** The changed files that every test depends on, which no import says. */
export const runsEverything = (files: readonly string[]) =>
  files.filter((file) => RUNS_EVERYTHING.some((pattern) => pattern.test(file)));

/**
 * Tests that build or start a whole app from its folder, which nothing in the test names. Anything
 * in the app, or in a package it's built from, reaches them.
 */
const WHOLE_APPS = [
  { test: 'apps/app/src/build/auth-startup.test.ts', app: /^apps\/app\// },
  // The client build and its first-load budgets, which no server, desktop or end-to-end file reaches.
  {
    test: 'apps/app/desktop/first-load-budget.build.test.ts',
    app: /^apps\/app\/(?!src\/server\/|desktop\/|e2e\/)/,
  },
  // The frame's page; its Android project has the Kotlin lane.
  { test: 'apps/frame/build/bundle.test.ts', app: /^apps\/frame\/(?!android\/)/ },
];

/**
 * The tests a change reaches in a way `--changed` can't follow, all paths relative to `root`. Of
 * `naming`, the tests that name a file by path to start it in a process of their own: the ones
 * that reach a changed file through what they import or name. And the tests of a whole app, when
 * the app or a package changed.
 */
export const startedTests = (
  root: string,
  naming: readonly string[],
  changed: readonly string[],
): string[] => {
  const { reaches, builds } = changeReach(root, changed);
  const whole = WHOLE_APPS.flatMap(({ test, app }) => (builds(app) ? [test] : []));

  return [...new Set([...whole, ...naming.filter(reaches)])].sort();
};

/**
 * The lanes for only the test files a change since `base` reaches through their imports, as
 * `bun test --changed` finds them. The repository's own tests in `tooling/` read the checkout
 * rather than import it, so no import leads to them: they all run, in a lane of their own. So do
 * `started`, the tests the change reaches by a path rather than an import, a few at a time like
 * the heavy lane, since they start processes.
 */
export const affectedLanes = (
  parallel: number,
  base: string,
  components: readonly string[],
  repository: readonly string[],
  started: readonly string[] = [],
): Lane[] => {
  const [main, ...rest] = testLanes(
    parallel,
    [`--changed=${base}`],
    components,
    HEAVY_TESTS.filter((file) => !started.includes(file)),
  );

  return [
    ...(main
      ? [
          {
            name: main.name,
            args: [
              ...main.args,
              ...[...repository, ...started].map((file) => `--path-ignore-patterns=${file}`),
            ],
          },
        ]
      : []),
    ...rest,
    ...(started.length
      ? [
          {
            name: 'started',
            args: [
              `--parallel=${Math.min(parallel, HEAVY_PARALLEL)}`,
              TIMINGS,
              ...started.map((file) => `./${file}`),
            ],
          },
        ]
      : []),
    ...(repository.length
      ? [
          {
            name: 'repository',
            args: [`--parallel=${parallel}`, TIMINGS, ...repository.map((file) => `./${file}`)],
          },
        ]
      : []),
  ];
};

const usage =
  'Usage: bun tooling/test-lanes.ts --parallel=N [--update-timings | --changed [base]] [--shard=I/N]';

const SHARD = /^--shard=([1-9]\d*)\/([1-9]\d*)$/;

// One of N, counted from one.
const validShard = (shard: string) => {
  const [, index, count] = SHARD.exec(shard) ?? [];

  return Number(index) <= Number(count);
};

type LaneOptions = { parallel: number; flags: string[]; changed?: string; shard?: string };

/**
 * `--parallel=N`, then either the flags every lane takes or `--changed` with the branch or commit
 * to compare against, `main` unless named, and `--shard=I/N` for one job's share of the files.
 * Nothing when they're anything else.
 */
export const laneOptions = (argv: readonly string[]): LaneOptions | undefined => {
  const parallel = Number(/^--parallel=(\d+)$/.exec(argv[0] ?? '')?.[1]);
  const shard = argv.slice(1).find((given) => SHARD.test(given));
  const rest = argv.slice(1).filter((given) => given !== shard);

  if (!Number.isInteger(parallel) || parallel < 1 || (shard && !validShard(shard)))
    return undefined;

  if (rest[0] === '--changed') {
    const [, base, ...extra] = rest;

    return extra.length || base?.startsWith('-')
      ? undefined
      : { parallel, flags: [], changed: base ?? BASE, ...(shard ? { shard } : {}) };
  }

  if (rest.some((given) => given !== '--update-timings')) return undefined;

  return { parallel, flags: rest, ...(shard ? { shard } : {}) };
};

/**
 * One job's share of each lane's files, as `bun test --shard` splits them, by how long each takes.
 * The lanes Bun doesn't run, like the Kotlin tests, have a job of their own, so no share has them.
 */
export const shardLanes = (lanes: readonly Lane[], shard: string): Lane[] =>
  lanes.filter(({ script }) => !script).map((lane) => ({ ...lane, args: [...lane.args, shard] }));

const repositoryTests = async (cwd: string) =>
  (await Array.fromAsync(new Bun.Glob('tooling/*.test.ts').scan({ cwd }))).sort();

/**
 * Test files outside `tooling/` and `components` that name a file by its path from their folder,
 * as `new URL('./x.ts', import.meta.url)`: what a test does to start code in a process of its own.
 */
export const testsNamingPaths = async (root: string, components: readonly string[]) => {
  const files: string[] = [];
  const glob = new Bun.Glob('{apps,packages}/**/*.test.{ts,tsx}');

  for await (const file of glob.scan({ cwd: root })) {
    if (file.includes('node_modules/') || file.includes('/dist/') || components.includes(file))
      continue;

    if (namedBeside(await Bun.file(`${root}/${file}`).text()).length) files.push(file);
  }

  return files.sort();
};

/** Every lane, or only what a change since `base` reaches, unless it touched what every test reads. */
const chooseLanes = async (cwd: string, { parallel, flags, changed }: LaneOptions) => {
  const components = await componentTests(cwd);

  if (!changed) return testLanes(parallel, flags, components);

  const files = changedFiles(cwd, changed);

  if (!files) {
    console.error(`Git could not compare the checkout with ${changed}.`);
    process.exit(2);
  }

  const everything = runsEverything(files);

  if (everything.length) {
    console.log(`Every test depends on ${everything.join(', ')}, so all of them run.`);

    return [...testLanes(parallel, flags, components), ...kotlinLane(files), ...swiftLane(files)];
  }

  const started = startedTests(cwd, await testsNamingPaths(cwd, components), files);

  return [
    ...affectedLanes(parallel, changed, components, await repositoryTests(cwd), started),
    ...kotlinLane(files),
    ...swiftLane(files),
  ];
};

if (import.meta.main) {
  const options = laneOptions(process.argv.slice(2));

  if (!options) {
    console.error(usage);
    process.exit(2);
  }

  let failed = 0;

  const chosen = await chooseLanes(ROOT, options);
  const lanes = options.shard ? shardLanes(chosen, options.shard) : chosen;

  // Every lane runs even when an earlier one fails, so one run reports everything that broke.
  for (const { name, args, script } of lanes) {
    const command = script ? ['run', script] : ['test', ...args];

    console.log(`\n${name} lane: bun ${command.join(' ')}\n`);

    const code = await Bun.spawn([process.execPath, ...command], {
      cwd: ROOT,
      stdio: ['inherit', 'inherit', 'inherit'],
    }).exited;

    if (code !== 0) failed = code;
  }

  process.exit(failed);
}
