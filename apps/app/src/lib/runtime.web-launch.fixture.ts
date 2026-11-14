import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chmod, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { hashKey } from '@/server/auth/key-hash';
import { LOCAL_LAUNCH_COMPLETE_PATH } from '@/server/auth/launch/local-launch-route';
import { prepareLocalProfile } from '@/server/auth/profiles/prepared-profile';
import { defaultSettings } from '@/server/settings/settings';

import {
  bindRuntimeListener,
  closeRuntime,
  getRuntime,
  onRuntimeClose,
  openRuntimeBrowserAfterListen,
} from './runtime.server';

// The folder everything here is written in, which the test makes and hands over.
const [, , phase, home] = process.argv;

assert(home);

const probe = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('fixture') });
const port = probe.port;

assert(port);
await probe.stop(true);

const origin = `http://127.0.0.1:${port}`;
const database = join(home, 'profile/local.sqlite');

const profile = await prepareLocalProfile({
  database,
  freshOwner: { username: 'fixture.owner', name: 'Fixture Owner' },
  device: {
    credential: join(home, 'device/key.json'),
    identity: async () => ({ uid: process.getuid?.() ?? 0, device: hashKey('fixture Mac') }),
  },
  initialSettings: { ...defaultSettings(), port, origin },
});

const runtime = await getRuntime({ profile });
const launches = join(home, 'launches');
const uid = process.getuid?.() ?? 0;

await assert.rejects(openRuntimeBrowserAfterListen({ directory: launches, uid }), /listener/);
await bindRuntimeListener(() => {
  const listener = Bun.serve({
    hostname: '127.0.0.1',
    port,
    fetch: (request) => runtime.api.fetch(request, '127.0.0.1'),
  });

  onRuntimeClose(() => listener.stop(true));

  return listener;
});
let issued = 0;
const issue = profile.auth.issuePrivateClaim;

profile.auth.issuePrivateClaim = async () => {
  issued += 1;

  return issue();
};
let file = '';
let claim = '';
let cookie = '';
const postHeaders = { origin, 'content-type': 'application/json' };

const opener = async (path: string) => {
  file = path;

  const html = await readFile(path, 'utf8');

  claim = html.match(/name="claim" value="([A-Za-z0-9_-]{64})"/)?.[1] ?? '';
  assert(claim);

  if (phase === 'opener-failure') throw new Error('fixture opener failed');

  const response = await fetch(`${origin}/api/auth/local-launch`, {
    method: 'POST',
    redirect: 'manual',
    headers: { origin: 'null', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ claim }),
  });

  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), `${origin}${LOCAL_LAUNCH_COMPLETE_PATH}`);
  assert.match(response.headers.getSetCookie().join(';'), /HttpOnly/);
  cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
};

const options = { directory: launches, uid, openFile: opener };
const first = openRuntimeBrowserAfterListen(options);

assert.equal(openRuntimeBrowserAfterListen(options), first);
await first;
assert.equal(issued, 1);

if (phase === 'opener-failure') {
  assert.deepEqual(await readdir(launches), []);

  const replay = await fetch(`${origin}/api/auth/local-launch`, {
    method: 'POST',
    headers: postHeaders,
    body: JSON.stringify({ claim }),
  });

  assert.equal(replay.status, 401);
} else {
  const session = async (headers = { cookie }) =>
    (await fetch(`${origin}/api/session`, { headers })).json();

  assert.equal((await session()).authenticated, true);
  assert.equal((await session({ cookie: '' })).authenticated, false);
  await session();
  await session();
  await openRuntimeBrowserAfterListen(options);
  assert.equal(issued, 1);

  const pending = await issue();

  assert.equal(
    (
      await fetch(`${origin}/api/auth/sign-out`, {
        method: 'POST',
        headers: { ...postHeaders, cookie },
      })
    ).status,
    200,
  );
  assert.equal((await session()).authenticated, false);

  for (const value of [pending.claim, claim]) {
    assert.equal(
      (
        await fetch(`${origin}/api/auth/local-launch`, {
          method: 'POST',
          headers: postHeaders,
          body: JSON.stringify({ claim: value }),
        })
      ).status,
      401,
    );
  }

  await openRuntimeBrowserAfterListen(options);
  assert.equal(issued, 1);
}

if (phase === 'cleanup-failure') {
  await chmod(file, 0o644);
  await assert.rejects(closeRuntime(), /close cleanly/);
  assert(existsSync(`${database}.lock`));
  await chmod(file, 0o600);
  await runtime.profile.close();
} else {
  await closeRuntime();
  assert.deepEqual(await readdir(launches), []);
  assert(!existsSync(`${database}.lock`));
}

console.log(`web-launch-${phase}-ok`);
