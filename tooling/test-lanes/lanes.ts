import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import * as z from 'zod';

import { APPLE, IOS, MACOS } from '../ios/xcode';
import { BASE, ROOT } from '../repo';
import { changeReach, namedBeside, UNIMPORTED } from './import-graph';

/**
 * Tests that start a whole backend, Vite, a model runtime or app in a process of their own. Each needs seconds of CPU
 * before it can answer, which other workers beside it starve past any fair timeout, so they run
 * after the rest with few workers of their own. End-to-end tests of a native library, like FFF's watcher,
 * run here too, so what they hold for the process can't reach other files.
 */
const HEAVY_TESTS = [
  'apps/app/desktop/backend-payload-launch.test.ts',
  'apps/app/src/build/auth-startup.test.ts',
  'apps/app/src/dev-server.test.ts',
  'apps/app/src/server/code/search/fff-watch.test.ts',
  'apps/app/src/server/models/discovery.test.ts',
  'apps/app/src/server/models/settings/global-settings-file.test.ts',
  'apps/app/src/server/runtime/runtime.backend.test.ts',
  'apps/app/src/server/runtime/runtime.server.test.ts',
  'apps/app/src/server/runtime/runtime.web-launch.test.ts',
  'apps/cli/tooling/build.test.ts',
  'packages/cli-shared/src/managed/workspaces/managed.test.ts',
];

const { scripts } = z
  .object({ scripts: z.record(z.string(), z.string()) })
  .parse(JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')));

// oxlint-disable-next-line visor/comments -- bun run check's stages run these
/**
 * The test files `bun run check` runs in its generated-file and budget stages. The lanes leave them
 * out, so each runs once.
 */
const CHECK_TESTS = [scripts['check:generated'], scripts['check:budgets']]
  .flatMap((script = '') => script.split(/\s+/))
  .filter((word) => /\.test\.tsx?$/.test(word));

const BunfigSchema = z.object({
  test: z.object({ preload: z.array(z.string()), pathIgnorePatterns: z.array(z.string()) }),
});

const BUNFIG = BunfigSchema.parse(
  Bun.TOML.parse(readFileSync(new URL('../../bunfig.toml', import.meta.url), 'utf8')),
);

/**
 * What bunfig.toml keeps out of every run, like other agents' checkouts. An ignore pattern on the
 * command line replaces these rather than adding to them, so the main lane passes them again.
 */
const BUNFIG_IGNORED = BUNFIG.test.pathIgnorePatterns;

const HEAVY_PARALLEL = 2;
const TEST_DIRECTORIES = ['apps', 'packages', 'tooling'];

/**
 * Test files that ask for a DOM of their own with a `@vitest-environment happy-dom` comment: the
 * in-process component tests. They run in a lane of their own with the React Compiler, as the app
 * ships, since the flag applies to every module a process loads.
 */
export const componentTests = async (root: string) => {
  const files: string[] = [];
  const glob = new Bun.Glob(`{${TEST_DIRECTORIES.join(',')}}/**/*.test.{ts,tsx}`);

  for await (const file of glob.scan({ cwd: root })) {
    if (file.includes('node_modules/') || file.includes('/dist/')) continue;

    const head = await Bun.file(`${root}/${file}`).slice(0, 300).text();

    if (/@vitest-environment\s+happy-dom/.test(head)) files.push(file);
  }

  return files.sort();
};

const ASKS_FOR_A_MAC = /\bmacTest\b|\bprocess\.platform\s*[!=]==\s*'darwin'/;

// oxlint-disable-next-line visor/comments -- the rule for what CI runs on a Mac
/**
 * The test files with a test only a Mac runs. Such a test skips itself elsewhere with `macTest` or
 * by `process.platform`, and that is what puts its file here, so no list has to name it.
 */
export const macTests = async (root: string) => {
  const files: string[] = [];
  const glob = new Bun.Glob(`{${TEST_DIRECTORIES.join(',')}}/**/*.test.{ts,tsx}`);

  for await (const file of glob.scan({ cwd: root })) {
    if (file.includes('node_modules/') || file.includes('/dist/') || CHECK_TESTS.includes(file)) {
      continue;
    }

    if (ASKS_FOR_A_MAC.test(await Bun.file(`${root}/${file}`).text())) files.push(file);
  }

  return files.sort();
};

const TIMINGS = '--timings=tooling/test-lanes/test-timings.json';

type Lane = { name: string; args: string[]; script?: string };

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
      ...[...BUNFIG_IGNORED, ...CHECK_TESTS, ...HEAVY_TESTS, ...components].map(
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

/** The lanes for only `files`, each file in the lane a full run gives it. */
export const lanesOf = (
  parallel: number,
  files: readonly string[],
  components: readonly string[],
): Lane[] => {
  const own = (lane: readonly string[]) => files.filter((file) => lane.includes(file));
  const main = files.filter((file) => !components.includes(file) && !HEAVY_TESTS.includes(file));
  const [, ...rest] = testLanes(parallel, [], own(components), own(HEAVY_TESTS));

  return [
    ...(main.length
      ? [
          {
            name: 'main',
            args: [`--parallel=${parallel}`, TIMINGS, ...main.map((file) => `./${file}`)],
          },
        ]
      : []),
    ...rest,
  ];
};

// oxlint-disable-next-line visor/comments -- bun --changed follows imports only
/**
 * Files every test depends on without importing them: those of every affected run, the lanes
 * script and this module, and what the preload loads before each file. `--changed` follows
 * imports alone, so a change to one of these runs everything.
 */
const RUNS_EVERYTHING = [...UNIMPORTED, /^tooling\/test-lanes\/(test-lanes|lanes)\.ts$/];

const PRELOADS = BUNFIG.test.preload.map((preload) => preload.replace(/^\.\//, ''));

const KOTLIN = /^apps\/frame\/(android\/|build\/kotlin-tests\.ts$)/;

// oxlint-disable-next-line visor/comments -- Gradle runs this by path
// Gradle runs this to write Kotlin from the TypeScript it imports.
const KOTLIN_GENERATOR = 'apps/frame/android/tools/generate.ts';

export const kotlinLane = (root: string, files: readonly string[]): Lane[] =>
  files.some((file) => KOTLIN.test(file)) || changeReach(root, files).reaches(KOTLIN_GENERATOR)
    ? [{ name: 'kotlin', args: [], script: 'frame:test:kotlin' }]
    : [];

const SWIFT_CHECKS = /^(?:tooling\/ios\/|\.swift-format$|\.swiftlint\.yml$)/;

/** Whether a change reaches what only a Mac checks: the Swift, its tooling, or a test of `macTests`. */
export const reachesMac = (root: string, tests: readonly string[], files: readonly string[]) =>
  files.some((file) => SWIFT_CHECKS.test(file)) ||
  swiftLane(files).length > 0 ||
  runsEverything(root, files).length > 0 ||
  tests.some(changeReach(root, files).reaches);

const SHARED_FIXTURES = 'packages/shared/shared-fixtures.json';

const sharedFixtures = z
  .array(z.string())
  .parse(JSON.parse(readFileSync(join(ROOT, SHARED_FIXTURES), 'utf8')));

const SWIFT_SOURCES = new Set([
  'tooling/ios/swift.ts',
  'tooling/ios/swiftlint.ts',
  'tooling/ios/xcode.ts',
  'tooling/ios/ios-contract.ts',
  SHARED_FIXTURES,
  ...sharedFixtures,
]);

const SWIFT = [IOS, MACOS, APPLE].map((directory) => `${directory}/`);

export const swiftLane = (files: readonly string[]): Lane[] =>
  files.some(
    (file) => SWIFT.some((directory) => file.startsWith(directory)) || SWIFT_SOURCES.has(file),
  )
    ? [{ name: 'swift', args: [], script: 'test:swift' }]
    : [];

export const runsEverything = (root: string, files: readonly string[]) => [
  ...files.filter((file) => RUNS_EVERYTHING.some((pattern) => pattern.test(file))),
  ...PRELOADS.filter(changeReach(root, files).reaches),
];

// oxlint-disable-next-line visor/comments
/**
 * Tests that build or start a whole app from its directory, which nothing in the test names. Anything
 * in the app, or in a package it's built from, reaches them.
 */
const WHOLE_APPS = [{ test: 'apps/app/src/build/auth-startup.test.ts', app: /^apps\/app\// }];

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

const SHARD = /^--shard=([1-9]\d*)\/([1-9]\d*)$/;

const validShard = (shard: string) => {
  const [, index, count] = SHARD.exec(shard) ?? [];

  return Number(index) <= Number(count);
};

export type LaneOptions = {
  parallel: number;
  flags: string[];
  changed?: string;
  shard?: string;
  mac?: boolean;
};

export const laneOptions = (argv: readonly string[]): LaneOptions | undefined => {
  const parallel = Number(/^--parallel=(\d+)$/.exec(argv[0] ?? '')?.[1]);
  const shard = argv.slice(1).find((given) => SHARD.test(given));
  const rest = argv.slice(1).filter((given) => given !== shard);

  if (!Number.isInteger(parallel) || parallel < 1 || (shard && !validShard(shard))) {
    return undefined;
  }

  if (rest[0] === '--mac') return rest.length > 1 ? undefined : { parallel, flags: [], mac: true };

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

const REPOSITORY_TESTS = [
  'tooling/*.test.ts',
  'tooling/{check,frame-icons,health,ios,lint,release,spacing,test-lanes}/*.test.ts',
];

export const repositoryTests = async (cwd: string) =>
  (
    await Promise.all(
      REPOSITORY_TESTS.map((pattern) => Array.fromAsync(new Bun.Glob(pattern).scan({ cwd }))),
    )
  )
    .flat()
    .filter((file) => !CHECK_TESTS.includes(file))
    .sort();

export const testsNamingPaths = async (root: string, components: readonly string[]) => {
  const files: string[] = [];
  const glob = new Bun.Glob('{apps,packages}/**/*.test.{ts,tsx}');

  for await (const file of glob.scan({ cwd: root })) {
    if (
      file.includes('node_modules/') ||
      file.includes('/dist/') ||
      components.includes(file) ||
      CHECK_TESTS.includes(file)
    ) {
      continue;
    }

    if (namedBeside(await Bun.file(`${root}/${file}`).text()).length) files.push(file);
  }

  return files.sort();
};
