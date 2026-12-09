import { afterEach, expect, test } from 'bun:test';

import { openDemoApi, refuseSpawns } from './api.fixture';
import { createDemoModels } from './models';
import { createDemoResponder, demoScenarios } from './script';

const cleanups: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

test("Copilot's usage pools come from no gh", async () => {
  const refused = refuseSpawns();

  const demo = await openDemoApi(() => ({
    modelOptions: createDemoModels(
      createDemoResponder(demoScenarios('http://127.0.0.1:9'), 'test-chambers'),
    ),
  }));

  cleanups.push(refused.restore, demo.close);

  expect(await (await demo.request('/api/usage/copilot')).json()).toMatchObject({
    organizations: [],
  });
  expect(refused.asked).toEqual([]);
});
