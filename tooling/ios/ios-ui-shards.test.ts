import { expect, test } from 'bun:test';

import { ROOT } from '../repo';
import type { Shard } from './ios-ui-shards';
import { planShards } from './ios-ui-shards';

const runs = (shard: Shard, name: string) =>
  shard.only.length ? shard.only.includes(name) : !shard.skip.includes(name);

const uiTestClasses = async () => {
  const names: string[] = [];

  for await (const path of new Bun.Glob('*.swift').scan({ cwd: `${ROOT}/apps/ios/VisorUITests` })) {
    const source = await Bun.file(`${ROOT}/apps/ios/VisorUITests/${path}`).text();

    for (const [, name] of source.matchAll(/^final class (\w+): (?:DemoTestCase|XCTestCase)/gm)) {
      if (name) names.push(name);
    }
  }

  return names;
};

test('a full run runs every UI test class, and one it has no time for, on exactly one shard', async () => {
  const classes = [...(await uiTestClasses()), 'BrandNewTests'];

  for (const count of [1, 2, 3]) {
    const shards = planShards([], count);

    expect(shards).toHaveLength(count);

    for (const name of classes) {
      expect(shards.filter((shard) => runs(shard, name))).toHaveLength(1);
    }
  }
});

test('a full run names only classes the UI tests have', async () => {
  const classes = new Set(await uiTestClasses());

  for (const shard of planShards([], 3)) {
    for (const name of [...shard.only, ...shard.skip]) expect(classes).toContain(name);
  }
});

test('--only keeps each class on one shard and starts no more shards than classes', () => {
  const only = ['GitTests/testChanges', 'TerminalTests', 'GitTests/testHistory'];
  const shards = planShards(only, 3);

  expect(shards).toHaveLength(2);
  expect(shards.flatMap((shard) => shard.only).toSorted()).toEqual(only.toSorted());
  expect(shards.find((shard) => shard.only.includes('GitTests/testChanges'))?.only).toContain(
    'GitTests/testHistory',
  );
  expect(planShards(['SignInTests'], 2)).toEqual([{ only: ['SignInTests'], skip: [] }]);
});
