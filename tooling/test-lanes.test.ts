import { expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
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
  testLanes,
} from './test-lanes';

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
      expect.stringContaining('@jest-environment happy-dom'),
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
