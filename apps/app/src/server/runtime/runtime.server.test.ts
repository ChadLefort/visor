import { afterEach, expect, it } from 'bun:test';
import { join } from 'node:path';

import { childHome, removeChildHomes, runBun } from '~/lib/processes/bun-child.fixture';

afterEach(removeChildHomes);

const runPhase = async (phase: string) => {
  const directory = await childHome('pi-runtime-');

  const { status, stdout, output } = await runBun(
    ['--no-install', new URL('./runtime.server.fixture.ts', import.meta.url).pathname, phase],
    {
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      HOME: directory,
      USERPROFILE: directory,
      VISOR_DATABASE: join(directory, 'profile/agent.sqlite'),
    },
  );

  expect(status, output).toBe(0);
  expect(stdout).toContain(`${phase.split(':')[0]} ok`);
};

it('imports without opening a profile and shares one process lock through reloads', async () => {
  await runPhase('lifecycle');
});

it('cannot publish or reopen an initializer after shutdown, even if the listener hook fails', async () => {
  await runPhase('cancelled-startup');
});

it.each(['listener', 'sign-in', 'api', 'application'])(
  'retains the owned profile after a failed %s drain and cannot reopen',
  async (failure) => {
    await runPhase(`failed-drain:${failure}`);
  },
);

it('keeps the runtime running when a stop during startup cannot release the profile', async () => {
  await runPhase('startup-retained');
});
