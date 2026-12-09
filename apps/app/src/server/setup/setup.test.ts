import { afterEach, expect, setSystemTime, test } from 'bun:test';

import type { ModelLogin } from '@visor/shared/setup/setup';

import { createSetup } from './setup';
import { createCliSkills } from './skills';
import type { ToolRunner } from './tool-check';

afterEach(() => {
  setSystemTime();
});

const modelLogin: ModelLogin = {
  status: async () => ({ providers: [], models: [] }),
  start: async (provider, method) => ({ provider, method, status: 'waiting' }),
  answer: () => {},
  cancel: () => {},
  signOut: async () => {},
};

const counted = () => {
  const runs: string[] = [];

  const toolRunner: ToolRunner = async (command, args) => {
    runs.push([command, ...args].join(' '));

    return { ok: true, output: `${command} 1.0.0` };
  };

  const setup = createSetup(
    () => Promise.reject(new Error('Settings are not read here.')),
    {
      signedIn: () => {},
      signedOut: async () => {},
      reloadModels: async () => {},
      cliSkills: createCliSkills(async () => ({ status: 'missing' })),
    },
    { modelLogin, toolRunner },
  );

  return { setup, runs };
};

test("a page's burst of requests checks each tool once, and they're checked again after it", async () => {
  const { setup, runs } = counted();

  setSystemTime(new Date('2026-11-13T09:00:00.000Z'));

  const first = await setup.tools();

  expect(runs).toContain('git --version');
  expect(runs).toContain('gh auth status --active');

  const once = runs.length;

  expect(await setup.tools()).toEqual(first);
  expect(runs).toHaveLength(once);

  setSystemTime(new Date('2026-11-13T09:00:05.000Z'));
  await setup.tools();
  expect(runs).toHaveLength(once * 2);
});

test('a tool link checks the tools again on the next read', async () => {
  const { setup, runs } = counted();

  await setup.tools();

  const once = runs.length;

  // A checkout carries no visor to link, so the link fails; what it tried may still have changed.
  await expect(setup.linkTool('visor')).rejects.toThrow("This app doesn't offer visor");
  await setup.tools();
  expect(runs).toHaveLength(once * 2);
});
