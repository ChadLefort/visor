import { afterEach, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as z from 'zod';

import { checkoutFiles } from '../repo';
import {
  affectedLanes,
  componentTests,
  kotlinLane,
  laneOptions,
  lanesOf,
  macTests,
  reachesMac,
  runsEverything,
  shardLanes,
  startedTests,
  swiftLane,
  testLanes,
  testsNamingPaths,
} from './lanes';

// Bun gives a DOM to any test file whose text asks for one, even in a string, so the ask these
// tests look for is put together rather than written out.
const DOM_COMMENT = ['@vitest', 'environment happy-dom'].join('-');
const ON_A_MAC = ["process.platform === 'dar", "win'"].join('');
const SIGNS = ['mac', 'Test'].join('');

const root = fileURLToPath(new URL('../..', import.meta.url));

const IGNORED = '--path-ignore-patterns=';

const named = (args: readonly string[] = []) =>
  args.filter((arg) => arg.startsWith('./')).map((arg) => arg.slice(2));

const HEAVY_TESTS = named(testLanes(4, []).find(({ name }) => name === 'heavy')?.args);

it('names only test files that exist, so a moved one cannot slip back into the main lane', () => {
  const [main] = testLanes(4, []);

  const leftOut = (main?.args ?? []).flatMap((arg) =>
    arg.startsWith(IGNORED) && /\.test\.tsx?$/.test(arg) ? [arg.slice(IGNORED.length)] : [],
  );

  expect(leftOut.length).toBeGreaterThan(0);
  expect(HEAVY_TESTS.length).toBeGreaterThan(0);

  for (const file of [...leftOut, ...HEAVY_TESTS]) {
    expect(existsSync(`${root}/${file}`), file).toBe(true);
  }
});

const runs = ({ args }: { args: string[] }, file: string) =>
  args.some((arg) => arg.startsWith('./'))
    ? args.includes(`./${file}`)
    : !args.some(
        (arg) => arg.startsWith(IGNORED) && new Bun.Glob(arg.slice(IGNORED.length)).match(file),
      );

it("runs every test file in exactly one lane, and leaves bun run check's own to it", async () => {
  const files = checkoutFiles(root, ['*.test.ts', '*.test.tsx']).filter((file) =>
    /^(apps|packages|tooling)\//.test(file),
  );

  const lanes = testLanes(4, [], await componentTests(root));

  const { scripts } = z
    .object({ scripts: z.record(z.string(), z.string()) })
    .parse(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')));

  const checked = new Set(
    [scripts['check:generated'], scripts['check:budgets']].flatMap((script = '') =>
      script.split(/\s+/),
    ),
  );

  expect(files.length).toBeGreaterThan(0);
  expect(
    lanes.filter((lane) => runs(lane, 'apps/app/desktop/first-load-budget.build.test.ts')),
  ).toEqual([]);

  for (const file of files) {
    expect([file, lanes.filter((lane) => runs(lane, file)).map(({ name }) => name)]).toEqual([
      file,
      checked.has(file) ? [] : [expect.any(String)],
    ]);
  }

  const { test } = z
    .object({ test: z.object({ pathIgnorePatterns: z.array(z.string()) }) })
    .parse(Bun.TOML.parse(readFileSync(join(root, 'bunfig.toml'), 'utf8')));

  // The command line replaces bunfig's patterns, so the main lane keeps them itself.
  for (const pattern of test.pathIgnorePatterns) {
    expect(lanes[0]?.args).toContain(`${IGNORED}${pattern}`);
  }
});

it('runs the component tests, and only them, compiled in a lane of their own', async () => {
  const components = await componentTests(root);

  expect(components.length).toBeGreaterThan(0);
  expect(components).not.toContain('tooling/test-lanes/lanes.test.ts');

  const lanes = testLanes(6, [], components);

  expect(lanes.filter(({ args }) => args.includes('--react-compiler'))).toEqual([
    expect.objectContaining({ name: 'components' }),
  ]);

  for (const file of components) {
    expect(lanes.filter((lane) => runs(lane, file)).map(({ name }) => name)).toEqual([
      'components',
    ]);
  }

  expect(testLanes(6, []).map(({ name }) => name)).toEqual(['main', 'heavy']);
});

it('passes the worker count and timings flags to every lane, giving the heavy one fewer workers', () => {
  const component = ['apps/app/src/web/Thing.test.tsx'];
  const one = testLanes(1, ['--update-timings'], component);

  expect(one.map(({ name }) => name)).toEqual(['main', 'components', 'heavy']);

  for (const { args } of one) {
    expect(args).toContain('--parallel=1');
    expect(args).toContain('--update-timings');
    expect(args.some((arg) => arg.startsWith('--timings='))).toBe(true);
  }

  const workers = (name: string) =>
    Number(
      testLanes(16, [], component)
        .find((lane) => lane.name === name)
        ?.args.find((arg) => arg.startsWith('--parallel='))
        ?.slice('--parallel='.length),
    );

  expect(workers('heavy')).toBeLessThan(workers('main'));
  expect(workers('heavy')).toBeGreaterThan(0);
});

it('reads --changed with the branch to compare against, main unless one is named', () => {
  expect(laneOptions(['--parallel=4'])).toEqual({ parallel: 4, flags: [] });
  expect(laneOptions(['--parallel=4', '--update-timings'])).toEqual({
    parallel: 4,
    flags: ['--update-timings'],
  });
  expect(laneOptions(['--parallel=4', '--changed'])).toEqual({
    parallel: 4,
    flags: [],
    changed: 'main',
  });
  expect(laneOptions(['--parallel=2', '--changed', 'origin/main'])?.changed).toBe('origin/main');

  expect(laneOptions(['--parallel=4', '--changed', '--update-timings'])).toBeUndefined();
  expect(laneOptions(['--parallel=4', '--changed', 'main', 'extra'])).toBeUndefined();
  expect(laneOptions(['--parallel=0', '--changed'])).toBeUndefined();
  expect(laneOptions(['--parallel=4', '--bail'])).toBeUndefined();
  expect(laneOptions(['--parallel=1', '--mac'])).toEqual({ parallel: 1, flags: [], mac: true });
  expect(laneOptions(['--parallel=1', '--mac', '--changed'])).toBeUndefined();
});

it('runs only what a change reaches in every lane, and the repository tests whatever changed', () => {
  const lanes = affectedLanes(
    4,
    'main',
    ['apps/app/src/web/Thing.test.tsx'],
    ['tooling/lint/package-boundaries.test.ts'],
  );

  expect(lanes.map(({ name }) => name)).toEqual(['main', 'components', 'heavy', 'repository']);

  const [main, components, heavy, repository] = lanes;

  for (const lane of [main, components, heavy]) expect(lane?.args).toContain('--changed=main');

  expect(repository?.args).not.toContain('--changed=main');
  expect(repository?.args).toContain('./tooling/lint/package-boundaries.test.ts');
  expect(main?.args).toContain('--path-ignore-patterns=tooling/lint/package-boundaries.test.ts');

  expect(affectedLanes(4, 'main', [], []).map(({ name }) => name)).toEqual(['main', 'heavy']);
});

it('names the changed files every test depends on without importing them', () => {
  expect(
    runsEverything(root, [
      'bun.lock',
      'bunfig.toml',
      'apps/app/bunfig.toml',
      'tsconfig.json',
      'apps/app/tsconfig.app.json',
      'tooling/test-lanes/test-lanes.ts',
      'tooling/test-lanes/lanes.ts',
    ]),
  ).toHaveLength(7);

  for (const preloaded of [
    'apps/app/src/test-setup.ts',
    'packages/testing/src/isolation/test-preload.fixture.ts',
    'packages/testing/src/isolation/isolation.ts',
    'apps/app/src/server/logging/logging.ts',
  ]) {
    expect(runsEverything(root, [preloaded])).toEqual(['apps/app/src/test-setup.ts']);
  }

  expect(
    runsEverything(root, [
      'apps/app/src/server/crons/chat.ts',
      'packages/testing/src/isolation/isolation.test.ts',
      'tooling/test-lanes/lanes.test.ts',
      'docs/internal/testing.md',
      'package.json',
    ]),
  ).toEqual([]);
});

it("runs the frame's Kotlin tests when its Android project or what Gradle generates Kotlin from changed", () => {
  const kotlin = (files: string[]) => kotlinLane(root, files);

  expect(kotlin(['apps/frame/android/src/main/kotlin/Frame.kt'])).toEqual([
    { name: 'kotlin', args: [], script: 'frame:test:kotlin' },
  ]);
  expect(kotlin(['apps/frame/build/kotlin-tests.ts'])).toHaveLength(1);
  expect(kotlin(['packages/frame-shared/src/devices/lights.ts'])).toHaveLength(1);
  expect(kotlin(['packages/shared/src/sharing/certificates.ts'])).toHaveLength(1);
  expect(kotlin(['packages/design-system/tokens.json'])).toHaveLength(1);
  expect(kotlin(['apps/frame/src/today/qr-cases.ts'])).toHaveLength(1);
  expect(kotlin(['apps/frame/src/frame.ts', 'apps/app/src/server/frame/route.ts'])).toEqual([]);
});

it('runs the Swift tests only when an app or what it shares changed', () => {
  expect(swiftLane(['apps/ios/Visor/App/AppModel.swift'])).toEqual([
    { name: 'swift', args: [], script: 'test:swift' },
  ]);
  expect(swiftLane(['apps/ios/Visor.xcodeproj/project.pbxproj'])).toHaveLength(1);
  expect(swiftLane(['apps/macos/VisorMac/VisorMacApp.swift'])).toHaveLength(1);
  expect(swiftLane(['packages/apple/VisorUI/App/AppModel.swift'])).toHaveLength(1);
  expect(swiftLane(['packages/shared/src/streams/snapshot-patch.fixtures.json'])).toHaveLength(1);
  expect(
    swiftLane(['packages/shared/src/transcript/conversation-messages.fixtures.json']),
  ).toHaveLength(1);
  expect(swiftLane(['packages/shared/shared-fixtures.json'])).toHaveLength(1);
  expect(swiftLane(['tooling/ios/ios-contract.ts'])).toHaveLength(1);
  expect(swiftLane(['tooling/ios/swift.ts'])).toHaveLength(1);
  expect(swiftLane(['tooling/ios/xcode.ts'])).toHaveLength(1);
  expect(
    swiftLane([
      'apps/app/src/server/api/api.ts',
      'packages/shared/src/chats/ticket.ts',
      'tooling/ios/ios-ghostty.ts',
      'packages/shared/src/crons/cron-schedule.fixtures.json',
      'apps/iosx/readme.md',
    ]),
  ).toEqual([]);
});

it('runs a file with a test only a Mac runs there, in the lane it has elsewhere', async () => {
  const directory = await repository();

  const files = {
    'apps/app/icon.test.ts': `test.if(${ON_A_MAC})('packs', () => {});\n`,
    'apps/app/signing.test.ts': `${SIGNS}('signs', () => {});\n`,
    'apps/app/Rows.test.tsx': `/** ${DOM_COMMENT} */\ntest.if(${ON_A_MAC})('x', () => {});\n`,
    'apps/app/fake.test.ts': "launch({ platform: 'darwin' });\n",
  };

  for (const [file, source] of Object.entries(files)) {
    await mkdir(dirname(join(directory, file)), { recursive: true });
    await writeFile(join(directory, file), source);
  }

  const mac = await macTests(directory);

  expect(mac).toEqual([
    'apps/app/Rows.test.tsx',
    'apps/app/icon.test.ts',
    'apps/app/signing.test.ts',
  ]);

  const heavy = HEAVY_TESTS.slice(0, 1);
  const lanes = lanesOf(1, [...mac, ...heavy], await componentTests(directory));

  expect(lanes.map(({ name, args }) => [name, named(args)])).toEqual([
    ['main', ['apps/app/icon.test.ts', 'apps/app/signing.test.ts']],
    ['components', ['apps/app/Rows.test.tsx']],
    ['heavy', heavy],
  ]);
  expect(lanesOf(1, [], [])).toEqual([]);
});

it('asks for a Mac when the change reaches Swift, its tooling or a test only a Mac runs', () => {
  const tests = ['apps/app/desktop/release-signing.test.ts'];
  const reaches = (file: string) => reachesMac(root, tests, [file]);

  expect(reaches('apps/ios/Visor/App/AppModel.swift')).toBe(true);
  expect(reaches('packages/apple/VisorKit/Sources/VisorKit/Resources/contract.json')).toBe(true);
  expect(reaches('tooling/ios/ios-ghostty.ts')).toBe(true);
  expect(reaches('.swiftlint.yml')).toBe(true);
  expect(reaches('bun.lock')).toBe(true);
  expect(reaches('apps/app/desktop/release-signing.ts')).toBe(true);
  expect(reaches('apps/app/src/web/home/home-card-size.ts')).toBe(false);
  expect(reaches('docs/internal/testing.md')).toBe(false);
});

const sharedFixtures = () =>
  z
    .array(z.string())
    .parse(JSON.parse(readFileSync(join(root, 'packages/shared/shared-fixtures.json'), 'utf8')));

it('lists only shared fixtures that exist, and runs the Swift tests when one changed', () => {
  const fixtures = sharedFixtures();

  expect(fixtures.length).toBeGreaterThan(0);

  for (const path of fixtures) {
    expect(existsSync(join(root, path)), path).toBe(true);
    expect(swiftLane([path]), path).toHaveLength(1);
  }
});

const KOTLIN_TOOLS = 'apps/frame/android/tools';

it('has Kotlin read each shared fixture for a rule it ports, and lists only fixtures Swift or Kotlin reads', () => {
  const fixtures = sharedFixtures();
  const listed = new Set(fixtures);

  const transpiler = new Bun.Transpiler({ loader: 'ts' });

  const imported = ['generate.ts', 'test-resources.ts']
    .flatMap((script) =>
      transpiler.scanImports(readFileSync(join(root, KOTLIN_TOOLS, script), 'utf8')),
    )
    .flatMap(({ path }) =>
      /^(?:node|bun):/.test(path)
        ? []
        : [relative(root, Bun.resolveSync(path, join(root, KOTLIN_TOOLS)))],
    );

  const read = imported.filter((path) => path.endsWith('.fixtures.json'));

  const ported = imported
    .map((path) => path.replace(/\.tsx?$/, '.fixtures.json'))
    .filter((path) => listed.has(path));

  expect(ported.length).toBeGreaterThan(0);

  for (const path of read) expect(listed.has(path), path).toBe(true);

  for (const path of ported) expect(read, path).toContain(path);

  const swift = checkoutFiles(root, ['*.swift'])
    .map((file) => readFileSync(join(root, file), 'utf8'))
    .join('\n');

  for (const path of fixtures) {
    expect(swift.includes(path) || read.includes(path), path).toBe(true);
  }
});

it("reads --shard for one job's share, with or without --changed", () => {
  expect(laneOptions(['--parallel=1', '--shard=2/4'])).toEqual({
    parallel: 1,
    flags: [],
    shard: '--shard=2/4',
  });
  expect(laneOptions(['--parallel=1', '--changed', 'origin/main', '--shard=1/2'])).toEqual({
    parallel: 1,
    flags: [],
    changed: 'origin/main',
    shard: '--shard=1/2',
  });
  expect(laneOptions(['--parallel=1', '--shard=1/2', '--changed'])?.changed).toBe('main');
  expect(laneOptions(['--parallel=4', '--update-timings', '--shard=1/2'])?.flags).toEqual([
    '--update-timings',
  ]);

  expect(laneOptions(['--parallel=1', '--shard=3/2'])).toBeUndefined();
  expect(laneOptions(['--parallel=1', '--shard=0/2'])).toBeUndefined();
  expect(laneOptions(['--parallel=1', '--shard=2'])).toBeUndefined();
});

it('gives every lane Bun runs its share, and leaves the Kotlin tests to their own job', () => {
  const lanes = shardLanes(
    [
      ...testLanes(1, [], ['apps/app/src/web/Thing.test.tsx']),
      ...kotlinLane(root, ['apps/frame/android/x']),
    ],
    '--shard=2/3',
  );

  expect(lanes.map(({ name }) => name)).toEqual(['main', 'components', 'heavy']);

  for (const lane of lanes) expect(lane.args.at(-1)).toBe('--shard=2/3');
});

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

const repository = async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'visor-test-lanes-')));

  directories.push(directory);

  const files = {
    'apps/cli/src/daemon.test.ts':
      "Bun.spawn(['bun', new URL('./daemon.ts', import.meta.url).pathname]);\n",
    'apps/cli/src/daemon.ts': "import { store } from './store';\nstore();\n",
    'apps/cli/src/store.ts': 'export const store = () => 1;\n',
    'apps/cli/src/cli.test.ts': "Bun.spawn(['bun', join(import.meta.dir, 'cli.ts')]);\n",
    'apps/cli/src/cli.ts': "import { store } from './store';\nstore();\n",
    'apps/cli/src/bench.test.ts': "Bun.spawn(['bun', import.meta.dir + '/bench.ts']);\n",
    'apps/cli/src/bench.ts': 'export const bench = 1;\n',
    'apps/cli/src/plain.test.ts': "import { store } from './store';\nstore();\n",
    'apps/cli/src/Page.test.tsx': `/** ${DOM_COMMENT} */\nnew URL('./store.ts', import.meta.url);\n`,
    'tooling/boundaries.test.ts': "new URL('../apps/cli/src/store.ts', import.meta.url);\n",
  };

  for (const [file, source] of Object.entries(files)) {
    await mkdir(dirname(join(directory, file)), { recursive: true });
    await writeFile(join(directory, file), source);
  }

  return directory;
};

const NAMING = [
  'apps/cli/src/bench.test.ts',
  'apps/cli/src/cli.test.ts',
  'apps/cli/src/daemon.test.ts',
];

it('finds the tests that name a file by its path, leaving the component and repository tests to their lanes', async () => {
  const directory = await repository();

  expect(await testsNamingPaths(directory, ['apps/cli/src/Page.test.tsx'])).toEqual(NAMING);
});

it('runs a test that starts code by path when that code, or what it imports, changed', async () => {
  const directory = await repository();
  const started = (changed: string[]) => startedTests(directory, NAMING, changed);

  expect(started(['apps/cli/src/daemon.ts'])).toEqual(['apps/cli/src/daemon.test.ts']);
  expect(started(['apps/cli/src/cli.ts'])).toEqual(['apps/cli/src/cli.test.ts']);
  expect(started(['apps/cli/src/bench.ts'])).toEqual(['apps/cli/src/bench.test.ts']);
  expect(started(['apps/cli/src/store.ts'])).toEqual(NAMING.slice(1));
  expect(started(['README.md', 'apps/cli/src/index.ts'])).toEqual([]);
  expect(startedTests(`${directory}/`, NAMING, ['apps/cli/src/daemon.ts'])).toEqual([
    'apps/cli/src/daemon.test.ts',
  ]);
});

it("runs a whole app's tests when the app or any package changed", async () => {
  const directory = await repository();
  const started = (changed: string[]) => startedTests(directory, [], changed);

  expect(started(['apps/app/src/web/Thing.tsx'])).toEqual([
    'apps/app/src/build/auth-startup.test.ts',
  ]);
  expect(started(['packages/frame-shared/src/wire/frame.ts'])).toEqual([
    'apps/app/src/build/auth-startup.test.ts',
  ]);
  expect(started(['apps/frame/src/frame.ts'])).toEqual([]);
  expect(started(['apps/frame/android/src/main/kotlin/Frame.kt'])).toEqual([]);
  expect(started(['apps/cli/src/index.ts'])).toEqual([]);
});

it('runs the started tests whole, once, in a lane of their own', () => {
  const started = ['apps/app/src/server/local-backend/daemon.test.ts', ...HEAVY_TESTS.slice(0, 1)];
  const lanes = affectedLanes(4, 'main', [], ['tooling/lint/package-boundaries.test.ts'], started);

  expect(lanes.map(({ name }) => name)).toEqual(['main', 'heavy', 'started', 'repository']);

  const [main, heavy, lane] = lanes;

  expect(lane?.args).not.toContain('--changed=main');
  expect(lane?.args).toContain('--parallel=2');
  expect(lane?.args.filter((arg) => arg.startsWith('./'))).toEqual(
    started.map((file) => `./${file}`),
  );

  for (const file of started) {
    expect(main?.args).toContain(`--path-ignore-patterns=${file}`);
    expect(heavy?.args).not.toContain(`./${file}`);
  }

  expect(affectedLanes(4, 'main', [], [], HEAVY_TESTS).map(({ name }) => name)).toEqual([
    'main',
    'started',
  ]);
});
