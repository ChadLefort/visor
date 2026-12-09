import { mock } from 'bun:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';

import { hashKey } from '~/server/auth/key-hash';
import { sharedProfilePaths } from '~/server/database/profile-paths';
import { connectBackend } from '~/server/local-backend/control';
import { capture } from '~/server/processes/capture';

const fixtureIdentity = async () => ({
  uid: process.getuid?.() ?? 0,
  device: hashKey('fixture runtime shared owner'),
});

await mock.module('../../server/auth/os-identity', () => ({
  readOsIdentityProvider: async () => fixtureIdentity,
  lazyOsIdentity: () => fixtureIdentity,
}));

const entry = await import('./runtime.server');

const endsWithin = (ms: number) =>
  Promise.race([
    entry.runtimeEnded().then(() => true),
    new Promise<boolean>((resolve) => {
      setTimeout(() => resolve(false), ms);
    }),
  ]);

const phase = process.argv[2];
const runtime = await entry.getRuntime();
const paths = sharedProfilePaths();
const root = await realpath(paths.root);
const database = runtime.store.path;
const descriptor = `${root}/runtime/backend.json`;

assert.equal(database, `${root}/state.sqlite`);
assert.equal(runtime.profile.configuration.port, 3141);
assert(!existsSync(descriptor), 'Control published before listener bind.');

if (phase === 'bind-failure') {
  await assert.rejects(
    entry.bindRuntimeListener(() => {
      throw new Error('fixture collision');
    }),
  );
  assert(!existsSync(descriptor));
  assert(!existsSync(`${database}.lock`));
} else {
  const listener = await entry.bindRuntimeListener(() => {
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: () => new Response('fixture'),
    });

    entry.onRuntimeClose(() => server.stop(true));

    return server;
  });

  const client = await connectBackend({ root });

  assert(client);
  assert.equal(client.origin, runtime.profile.configuration.origin);
  assert((await client.claimSession()).claim);

  if (phase === 'restart') {
    entry.enableRuntimeRestart();
    await runtime.app.link.invite({ origin: 'https://fixture.example.test' });

    const backend = (await runtime.app.link.backends())[0]?.backend;

    assert(backend?.available);

    if (process.env.VISOR_FIXTURE_BOOT_ID) {
      assert.notEqual(backend.bootId, process.env.VISOR_FIXTURE_BOOT_ID);
      assert.equal(String(process.pid), process.env.VISOR_FIXTURE_PID);
      await entry.closeRuntime();
      assert(!existsSync(descriptor));
      assert(!existsSync(`${database}.lock`));
    } else {
      process.env.VISOR_FIXTURE_BOOT_ID = backend.bootId;
      process.env.VISOR_FIXTURE_PID = String(process.pid);
      await runtime.app.link.restartBackend({
        url: 'https://fixture.example.test',
        bootId: backend.bootId,
      });
      await new Promise(() => {});
    }
  } else if (phase === 'reuse') {
    const published = await readFile(descriptor, 'utf8');

    for (const launcher of ['../../dev.ts', '../../../serve.ts']) {
      const { code, stdout, stderr } = await capture(
        [
          process.execPath,
          '--no-env-file',
          '--no-install',
          new URL(launcher, import.meta.url).pathname,
          '--no-open',
        ],
        {
          env: {
            PATH: '/usr/bin:/bin',
            // oxlint-disable-next-line no-restricted-syntax -- Hands the test's temporary home on to a child, and writes nothing there itself.
            HOME: process.env.HOME,
            // oxlint-disable-next-line no-restricted-syntax -- As for HOME above.
            USERPROFILE: process.env.HOME,
            TMPDIR: process.env.TMPDIR,
          },
        },
      );

      if (launcher === '../../dev.ts') {
        assert.equal(code, 1, stderr);
        assert.match(stderr, /Development cannot reuse an existing backend/);
        assert.match(stderr, /old code without HMR/);
        assert.match(stderr, /bun run backend:stop/);
        assert.match(stderr, /No backend was stopped/);
        assert(!stdout.includes('Reusing the existing Visor backend'));
      } else {
        assert.equal(code, 0, stderr);
        assert.match(stdout, /Reusing the existing Visor backend/);
      }

      assert(!stdout.includes('VITE'), 'Launcher started Vite against an existing backend.');
      assert.equal(await readFile(descriptor, 'utf8'), published);
      assert(existsSync(`${database}.lock`), 'Launcher released existing profile ownership.');

      const preserved = await connectBackend({ root });

      assert(preserved);
      assert.equal(preserved.instanceId, client.instanceId);
      assert((await preserved.claimSession()).claim);
      assert.equal(await (await fetch(`http://127.0.0.1:${listener.port}`)).text(), 'fixture');
    }

    await entry.closeRuntime();
  } else if (phase === 'failed-drain') {
    const closeApp = runtime.app.close;

    runtime.app.close = async () => {
      throw new Error('fixture drain failed');
    };
    await assert.rejects(client.shutdown());
    assert(existsSync(descriptor), 'Failed drain removed discovery proof.');
    assert(existsSync(`${database}.lock`), 'Failed drain released profile ownership.');
    await assert.rejects(client.claimSession());
    await assert.rejects(entry.closeRuntime());
    assert.equal(await endsWithin(200), false, 'A failed drain ended the runtime.');
    await closeApp();
    // This is fixture teardown, not a successful runtime shutdown.
    await runtime.profile.close();
  } else if (phase === 'private-stop') {
    await client.shutdown();
    assert(await endsWithin(5000), 'backend:stop never ended the runtime.');
    await entry.closeRuntime();
    assert(!existsSync(descriptor));
    assert(!existsSync(`${database}.lock`));
  } else {
    await entry.closeRuntime();
    assert(await endsWithin(1000), 'Closing never ended the runtime.');
    assert(!existsSync(descriptor));
    assert(!existsSync(`${database}.lock`));
  }
}

console.log(`runtime-backend-${phase}-ok`);

// A failed drain deliberately retains the control listener until process exit.
if (phase === 'failed-drain') process.exit(0);
