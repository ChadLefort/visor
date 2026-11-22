import { afterEach, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  affectedLanes,
  BUNFIG_IGNORED,
  componentTests,
  HEAVY_TESTS,
  kotlinLane,
  laneOptions,
  runsEverything,
  shardLanes,
  startedTests,
  swiftFixtures,
  swiftLane,
  testLanes,
  testsNamingPaths,
} from './test-lanes';

// Bun gives a DOM to any test file whose text asks for one, even in a string, so the ask these
// tests look for is put together rather than written out.
const DOM_COMMENT = ['@vitest', 'environment happy-dom'].join('-');

const root = fileURLToPath(new URL('..', import.meta.url));

it('names only test files that exist, so a moved one cannot slip back into the main lane', () => {
  for (const file of HEAVY_TESTS) expect(existsSync(`${root}/${file}`), file).toBe(true);
});

it('leaves the heavy tests out of the main lane and runs only them in the heavy one', () => {
  const [main, heavy] = testLanes(6, ['--update-timings']);

  for (const file of HEAVY_TESTS) {
    expect(main?.args).toContain(`--path-ignore-patterns=${file}`);
    expect(heavy?.args).toContain(`./${file}`);
  }

  // The command line replaces bunfig's patterns, so the main lane keeps them itself.
  expect(BUNFIG_IGNORED).toEqual(expect.arrayContaining(['.claude/**', '.cache/**', '**/dist/**']));

  for (const pattern of BUNFIG_IGNORED)
    expect(main?.args).toContain(`--path-ignore-patterns=${pattern}`);

  expect(main?.args).toContain('--parallel=6');
  expect(heavy?.args).toContain('--parallel=2');

  for (const lane of [main, heavy]) {
    expect(lane?.args).toContain('--timings=tooling/test-timings.json');
    expect(lane?.args).toContain('--update-timings');
  }
});

it('runs the component tests, and only them, compiled in a lane of their own', async () => {
  const components = await componentTests(root);

  expect(components.length).toBeGreaterThan(0);
  expect(components).not.toContain('tooling/test-lanes.test.ts');

  // Each is a component test by its own first lines, whatever it's called.
  for (const file of components)
    expect([file, (await Bun.file(join(root, file)).text()).slice(0, 300)]).toEqual([
      file,
      expect.stringContaining(DOM_COMMENT),
    ]);

  const [main, compiled, heavy] = testLanes(6, [], components);

  expect(compiled?.name).toBe('components');
  expect(compiled?.args).toContain('--react-compiler');
  expect(main?.args).not.toContain('--react-compiler');
  expect(heavy?.args).not.toContain('--react-compiler');

  for (const file of components) {
    expect(main?.args).toContain(`--path-ignore-patterns=${file}`);
    expect(compiled?.args).toContain(`./${file}`);
  }

  // With no component tests, there's no lane to run the whole suite unfiltered.
  expect(testLanes(6, []).map(({ name }) => name)).toEqual(['main', 'heavy']);
});

it('runs the heavy lane with no more workers than the main lane', () => {
  const [main, heavy] = testLanes(1, []);

  expect(main?.args).toContain('--parallel=1');
  expect(heavy?.args).toContain('--parallel=1');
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

  // Timings from part of the suite would stand in for the whole of it.
  expect(laneOptions(['--parallel=4', '--changed', '--update-timings'])).toBeUndefined();
  expect(laneOptions(['--parallel=4', '--changed', 'main', 'extra'])).toBeUndefined();
  expect(laneOptions(['--parallel=0', '--changed'])).toBeUndefined();
  expect(laneOptions(['--parallel=4', '--bail'])).toBeUndefined();
});

it('runs only what a change reaches in every lane, and the repository tests whatever changed', () => {
  const lanes = affectedLanes(
    4,
    'main',
    ['apps/app/src/web/Thing.test.tsx'],
    ['tooling/package-boundaries.test.ts'],
  );

  expect(lanes.map(({ name }) => name)).toEqual(['main', 'components', 'heavy', 'repository']);

  const [main, components, heavy, repository] = lanes;

  for (const lane of [main, components, heavy]) expect(lane?.args).toContain('--changed=main');

  // No import leads to a test that reads the checkout, so they run unfiltered, and only once.
  expect(repository?.args).not.toContain('--changed=main');
  expect(repository?.args).toContain('./tooling/package-boundaries.test.ts');
  expect(main?.args).toContain('--path-ignore-patterns=tooling/package-boundaries.test.ts');

  // A lane given no files would run every test.
  expect(affectedLanes(4, 'main', [], []).map(({ name }) => name)).toEqual(['main', 'heavy']);
});

it('names the changed files every test depends on without importing them', () => {
  expect(
    runsEverything([
      'bun.lock',
      'bunfig.toml',
      'apps/app/bunfig.toml',
      'tsconfig.json',
      'apps/app/tsconfig.app.json',
      'tooling/test-lanes.ts',
      'apps/app/src/test-setup.ts',
      'packages/testing/src/isolation.ts',
    ]),
  ).toHaveLength(8);

  expect(
    runsEverything([
      'apps/app/src/server/crons/chat.ts',
      'packages/testing/src/isolation.test.ts',
      'tooling/test-lanes.test.ts',
      'docs/internal/testing.md',
      'package.json',
    ]),
  ).toEqual([]);
});

it("runs the frame's Kotlin tests only when its Android project changed", () => {
  expect(kotlinLane(['apps/frame/android/src/main/kotlin/Frame.kt'])).toEqual([
    { name: 'kotlin', args: [], script: 'frame:test:kotlin' },
  ]);
  expect(kotlinLane(['apps/frame/build/kotlin-tests.ts'])).toHaveLength(1);
  expect(kotlinLane(['apps/frame/src/frame.ts', 'apps/app/src/server/frame/route.ts'])).toEqual([]);
});

it("runs the iPhone app's Swift tests only when the app or what it shares changed", () => {
  expect(swiftLane(['apps/ios/Visor/App/AppModel.swift'])).toEqual([
    { name: 'swift', args: [], script: 'test:swift' },
  ]);
  expect(swiftLane(['apps/ios/Visor.xcodeproj/project.pbxproj'])).toHaveLength(1);
  expect(swiftLane(['packages/shared/src/snapshot-patch.fixtures.json'])).toHaveLength(1);
  expect(swiftLane(['apps/app/src/web/conversation/presentation.fixtures.json'])).toHaveLength(1);
  expect(swiftLane(['tooling/ios-contract.ts'])).toHaveLength(1);
  expect(swiftLane(['tooling/swift.ts'])).toHaveLength(1);
  expect(swiftLane(['tooling/xcode.ts'])).toHaveLength(1);
  expect(
    swiftLane([
      'apps/app/src/server/api.ts',
      'packages/shared/src/types.ts',
      'tooling/ios-ghostty.ts',
      'apps/iosx/readme.md',
    ]),
  ).toEqual([]);
});

it('runs the Swift tests for every fixture a Swift test reads with sharedFixture', async () => {
  const root = await mkdtemp(join(tmpdir(), 'swift-fixtures-'));
  const tests = join(root, 'apps/ios/VisorKit/Tests/VisorKitTests');

  try {
    await mkdir(tests, { recursive: true });
    await writeFile(
      join(tests, 'Rules.swift'),
      'let cases = try sharedFixture(\n  "packages/shared/src/new-rule.fixtures.json", as: [Case].self)\nlet other = fixture("dashboard.json")\n',
    );

    expect([...swiftFixtures(root)]).toEqual(['packages/shared/src/new-rule.fixtures.json']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }

  for (const path of swiftFixtures()) expect(swiftLane([path])).toHaveLength(1);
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
      ...kotlinLane(['apps/frame/android/x']),
    ],
    '--shard=2/3',
  );

  expect(lanes.map(({ name }) => name)).toEqual(['main', 'components', 'heavy']);

  for (const lane of lanes) expect(lane.args.at(-1)).toBe('--shard=2/3');
});

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

// A small repository: tests that start a module they name by path, one that imports its module,
// and a component test.
const repository = async () => {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'visor-test-lanes-')));

  folders.push(folder);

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
    await mkdir(dirname(join(folder, file)), { recursive: true });
    await writeFile(join(folder, file), source);
  }

  return folder;
};

const NAMING = [
  'apps/cli/src/bench.test.ts',
  'apps/cli/src/cli.test.ts',
  'apps/cli/src/daemon.test.ts',
];

it('finds the tests that name a file by its path, leaving the component and repository tests to their lanes', async () => {
  const folder = await repository();

  expect(await testsNamingPaths(folder, ['apps/cli/src/Page.test.tsx'])).toEqual(NAMING);
});

it('runs a test that starts code by path when that code, or what it imports, changed', async () => {
  const folder = await repository();
  const started = (changed: string[]) => startedTests(folder, NAMING, changed);

  expect(started(['apps/cli/src/daemon.ts'])).toEqual(['apps/cli/src/daemon.test.ts']);
  expect(started(['apps/cli/src/cli.ts'])).toEqual(['apps/cli/src/cli.test.ts']);
  expect(started(['apps/cli/src/bench.ts'])).toEqual(['apps/cli/src/bench.test.ts']);
  // What the started modules import; the bench imports nothing.
  expect(started(['apps/cli/src/store.ts'])).toEqual(NAMING.slice(1));
  expect(started(['README.md', 'apps/cli/src/index.ts'])).toEqual([]);
  // The script's own folder ends in a slash.
  expect(startedTests(`${folder}/`, NAMING, ['apps/cli/src/daemon.ts'])).toEqual([
    'apps/cli/src/daemon.test.ts',
  ]);
});

it("runs a whole app's tests when the app or any package changed", async () => {
  const folder = await repository();
  const started = (changed: string[]) => startedTests(folder, [], changed);

  expect(started(['apps/frame/src/frame.ts'])).toEqual(['apps/frame/build/bundle.test.ts']);
  expect(started(['apps/app/src/web/Thing.tsx'])).toEqual([
    'apps/app/desktop/first-load-budget.build.test.ts',
    'apps/app/src/build/auth-startup.test.ts',
  ]);
  // Server code never reaches the client build.
  expect(started(['apps/app/src/server/Thing.ts'])).toEqual([
    'apps/app/src/build/auth-startup.test.ts',
  ]);
  expect(started(['packages/shared/src/frame.ts'])).toEqual([
    'apps/app/desktop/first-load-budget.build.test.ts',
    'apps/app/src/build/auth-startup.test.ts',
    'apps/frame/build/bundle.test.ts',
  ]);
  // The frame's Android project builds no page, and the CLI is neither app.
  expect(started(['apps/frame/android/src/main/kotlin/Frame.kt'])).toEqual([]);
  expect(started(['apps/cli/src/index.ts'])).toEqual([]);
});

it('runs the started tests whole, once, in a lane of their own', () => {
  const started = ['apps/app/src/server/local-backend/daemon.test.ts', ...HEAVY_TESTS.slice(0, 1)];
  const lanes = affectedLanes(4, 'main', [], ['tooling/package-boundaries.test.ts'], started);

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

  // A heavy lane left with no files would run every test.
  expect(affectedLanes(4, 'main', [], [], HEAVY_TESTS).map(({ name }) => name)).toEqual([
    'main',
    'started',
  ]);
});
