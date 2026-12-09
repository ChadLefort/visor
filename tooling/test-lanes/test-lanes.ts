import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import * as z from 'zod';

import { SKIPPED } from '../check/check-output';
import { IOS } from '../ios/xcode';
import { BASE, changedFiles, ROOT } from '../repo';
import { changeReach, namedBeside, UNIMPORTED } from './import-graph';

/**
 * Tests that start a whole backend, Vite, a model runtime or app in a process of their own. Each needs seconds of CPU
 * before it can answer, which other workers beside it starve past any fair timeout, so they run
 * after the rest with few workers of their own. End-to-end tests of a native library, like FFF's watcher,
 * run here too, so what they hold for the process can't reach other files.
 */
export const HEAVY_TESTS = [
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
export const CHECK_TESTS = [scripts['check:generated'], scripts['check:budgets']]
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
export const BUNFIG_IGNORED = BUNFIG.test.pathIgnorePatterns;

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

/**
 * Files every test depends on without importing them: those of every affected run, this script,
 * and what the preload loads before each file. `--changed` follows imports alone, so a change to
 * one of these runs everything.
 */
const RUNS_EVERYTHING = [...UNIMPORTED, /^tooling\/test-lanes\/test-lanes\.ts$/];

const PRELOADS = BUNFIG.test.preload.map((preload) => preload.replace(/^\.\//, ''));

const KOTLIN = /^apps\/frame\/(android\/|build\/kotlin-tests\.ts$)/;

// oxlint-disable-next-line visor/comments -- Gradle runs this by path
// Gradle runs this to write Kotlin from the TypeScript it imports.
const KOTLIN_GENERATOR = 'apps/frame/android/tools/generate.ts';

export const kotlinLane = (root: string, files: readonly string[]): Lane[] =>
  files.some((file) => KOTLIN.test(file)) || changeReach(root, files).reaches(KOTLIN_GENERATOR)
    ? [{ name: 'kotlin', args: [], script: 'frame:test:kotlin' }]
    : [];

const SHARED_FIXTURES = 'packages/shared/shared-fixtures.json';

export const sharedFixtures = (root = ROOT) =>
  z.array(z.string()).parse(JSON.parse(readFileSync(join(root, SHARED_FIXTURES), 'utf8')));

const SWIFT_SOURCES = new Set([
  'tooling/swift.ts',
  'tooling/ios/swiftlint.ts',
  'tooling/ios/xcode.ts',
  'tooling/ios/ios-contract.ts',
  SHARED_FIXTURES,
  ...sharedFixtures(),
]);

export const swiftLane = (files: readonly string[]): Lane[] =>
  files.some((file) => file.startsWith(`${IOS}/`) || SWIFT_SOURCES.has(file))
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

const usage =
  'Usage: bun tooling/test-lanes/test-lanes.ts --parallel=N [--update-timings | --changed [base]] [--shard=I/N]';

const SHARD = /^--shard=([1-9]\d*)\/([1-9]\d*)$/;

const validShard = (shard: string) => {
  const [, index, count] = SHARD.exec(shard) ?? [];

  return Number(index) <= Number(count);
};

type LaneOptions = { parallel: number; flags: string[]; changed?: string; shard?: string };

export const laneOptions = (argv: readonly string[]): LaneOptions | undefined => {
  const parallel = Number(/^--parallel=(\d+)$/.exec(argv[0] ?? '')?.[1]);
  const shard = argv.slice(1).find((given) => SHARD.test(given));
  const rest = argv.slice(1).filter((given) => given !== shard);

  if (!Number.isInteger(parallel) || parallel < 1 || (shard && !validShard(shard))) {
    return undefined;
  }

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
  'tooling/{check,health,ios,lint,test-lanes}/*.test.ts',
];

const repositoryTests = async (cwd: string) =>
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

const chooseLanes = async (cwd: string, { parallel, flags, changed }: LaneOptions) => {
  const components = await componentTests(cwd);

  if (!changed) return testLanes(parallel, flags, components);

  const files = changedFiles(cwd, changed);

  if (!files) {
    console.error(`Git could not compare the checkout with ${changed}.`);
    process.exit(2);
  }

  const everything = runsEverything(cwd, files);

  if (everything.length) {
    console.log(`Every test depends on ${everything.join(', ')}, so all of them run.`);

    return [
      ...testLanes(parallel, flags, components),
      ...kotlinLane(cwd, files),
      ...swiftLane(files),
    ];
  }

  const started = startedTests(cwd, await testsNamingPaths(cwd, components), files);

  return [
    ...affectedLanes(parallel, changed, components, await repositoryTests(cwd), started),
    ...kotlinLane(cwd, files),
    ...swiftLane(files),
  ];
};

const runScript = async (script: string) => {
  const child = Bun.spawn([process.execPath, 'run', script], {
    cwd: ROOT,
    stdio: ['inherit', 'pipe', 'inherit'],
  });

  const decoder = new TextDecoder();
  let output = '';

  for await (const chunk of child.stdout) {
    process.stdout.write(chunk);
    output += decoder.decode(chunk, { stream: true });
  }

  const skipped = output.split('\n').filter((line) => line.includes(SKIPPED));

  return { code: await child.exited, skipped };
};

const runTests = (args: string[]) =>
  Bun.spawn([process.execPath, 'test', ...args], {
    cwd: ROOT,
    stdio: ['inherit', 'inherit', 'inherit'],
  }).exited;

if (import.meta.main) {
  const options = laneOptions(process.argv.slice(2));

  if (!options) {
    console.error(usage);
    process.exit(2);
  }

  let failed = 0;
  const notRun: string[] = [];

  const chosen = await chooseLanes(ROOT, options);
  const lanes = options.shard ? shardLanes(chosen, options.shard) : chosen;

  for (const { name, args, script } of lanes) {
    const command = script ? ['run', script] : ['test', ...args];

    console.log(`\n${name} lane: bun ${command.join(' ')}\n`);

    const { code, skipped } = script
      ? await runScript(script)
      : { code: await runTests(args), skipped: [] };

    notRun.push(...skipped.map((line) => `${name} lane didn't run: ${line}`));

    if (code !== 0) failed = code;
  }

  if (notRun.length) console.log(`\n${notRun.join('\n')}`);

  process.exit(failed);
}
