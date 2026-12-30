import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

import { profileHeld } from '~/server/database/profile-lock';

import type * as Entry from './runtime.server';

const [phase = '', failure = ''] = (process.argv[2] ?? '').split(':');
const database = process.env.VISOR_DATABASE ?? '';

const RUNTIME = new URL('./runtime.server.ts', import.meta.url).href;

const bootstrap = async () => {
  const { bootstrapOwner } = await import('~/server/auth/owner-store');

  await bootstrapOwner(
    { database, origin: 'http://127.0.0.1:4310' },
    {
      username: 'fixture.owner',
      name: 'Fixture Owner',
      email: 'owner@example.invalid',
      password: 'fixture-only-password',
    },
  );
};

const load = (variant: string): Promise<typeof Entry> => import(`${RUNTIME}?${variant}`);

const lifecycle = async () => {
  await load('first');
  assert(!existsSync(database), 'Import opened SQLite.');
  await bootstrap();

  const second = await load('second');
  const reload = await load('reload');
  const opening = second.getRuntime();

  assert.equal(opening, reload.getRuntime(), 'HMR created a second initializer.');

  const [a, b] = await Promise.all([opening, reload.getRuntime()]);

  assert.equal(a, b, 'HMR created another harness.');
  assert(await profileHeld(database), 'Missing ownership lock.');
  assert.equal(
    (await a.app.dashboard()).tickets.length,
    0,
    'Startup admitted a ticket without Start.',
  );
  await Promise.all([second.closeRuntime(), reload.closeRuntime()]);
  assert(!(await profileHeld(database)), 'Ownership lock leaked.');
  await assert.rejects(reload.getRuntime(), Error, 'Runtime reopened during shutdown.');
};

const cancelledStartup = async () => {
  await bootstrap();

  const runtime = await load('cancelled');

  runtime.onRuntimeClose(() => {
    throw new Error('fixture listener failure');
  });

  const opening = runtime.getRuntime();
  const closing = runtime.closeRuntime();

  await assert.rejects(opening, Error, 'Cancelled startup initialized.');
  await assert.rejects(closing, Error, 'Listener failure disappeared.');
  assert(!(await profileHeld(database)), 'Shutdown released before cleanup.');
  assert.throws(runtime.getRuntimeConfig, Error, 'Cancelled startup published configuration.');
  await assert.rejects(runtime.getRuntime(), Error, 'Stopped runtime reopened.');
};

const failedDrain = async () => {
  await bootstrap();

  const entry = await load('drain');
  const runtime = await entry.getRuntime();
  const appClose = runtime.app.close;
  const authClose = runtime.auth.close;

  const fail = async () => {
    throw new Error('fixture drain failure');
  };

  if (failure === 'listener') entry.onRuntimeClose(fail);

  if (failure === 'sign-in') {
    runtime.auth.close = () => {
      throw new Error('fixture drain failure');
    };
  }

  if (failure === 'api') runtime.api.close = fail;

  if (failure === 'application') runtime.app.close = fail;

  const closing = entry.closeRuntime();

  assert.equal(entry.closeRuntime(), closing);
  await assert.rejects(closing, /close cleanly/);
  assert(await profileHeld(database), 'Failed drain released ownership.');
  await assert.rejects(entry.getRuntime(), /shutting down/);
  assert.throws(entry.getRuntimeConfig);

  if (failure !== 'application') {
    assert.equal((await runtime.app.harness.closed).kind, 'closed', 'The application stayed open.');
  }

  runtime.auth.close = authClose;
  await appClose();
  await runtime.profile.close();
};

const startupRetained = async () => {
  await bootstrap();

  const { prepareLocalProfile } = await import('~/server/auth/profiles/prepared-profile');
  const profile = await prepareLocalProfile({ database });
  const close = profile.close;

  profile.close = async () => {
    throw new Error('fixture profile close failure');
  };

  const runtime = await load('retained');
  let ended = false;

  void runtime.runtimeEnded().then(() => {
    ended = true;
  });

  const opening = runtime.getRuntime({ profile });
  const closing = runtime.closeRuntime();

  await assert.rejects(opening);
  await assert.rejects(closing, /close cleanly/);
  assert(await profileHeld(database), 'Failed startup cleanup released ownership.');
  assert.equal(ended, false, 'A startup that kept ownership ended the runtime.');
  await close();
};

const PHASES: Record<string, () => Promise<void>> = {
  lifecycle,
  'cancelled-startup': cancelledStartup,
  'failed-drain': failedDrain,
  'startup-retained': startupRetained,
};

const run = PHASES[phase];

if (!run) throw new Error(`No runtime phase ${phase}.`);

await run();
console.log(`${phase} ok`);
