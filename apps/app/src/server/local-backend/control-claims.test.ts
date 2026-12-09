import { afterEach, expect, it } from 'bun:test';
import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { connectBackend, startBackendControl } from './control';
import { fixtureServices } from './control.fixture';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) {
    await close();
  }
});

const fixture = async () => {
  const root = await realpath(await mkdtemp('/tmp/pbe-'));
  const database = join(root, 'state.sqlite');
  const runtime = join(root, 'runtime');
  const http = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('fixture') });
  const origin = `http://127.0.0.1:${http.port}`;

  cleanup.push(async () => {
    await http.stop(true);
    await rm(root, { recursive: true, force: true });
  });

  return { root, database, runtime, origin };
};

it('preserves the issuer expiry and refuses invalid or expired issuer claims', async () => {
  const f = await fixture();
  const actualExpiry = Date.now() + 30_000;
  let expiresAt = actualExpiry;

  const control = await startBackendControl({
    ...fixtureServices,
    ...f,
    assertOwner: async () => {},
    issueClaim: async () => ({ claim: 'fixture-claim', expiresAt }),
    shutdown: async () => {},
  });

  cleanup.push(control.close);

  const client = await connectBackend(f);

  expect(client).toBeDefined();
  expect(await client?.claimSession()).toEqual({ claim: 'fixture-claim', expiresAt: actualExpiry });

  for (const invalid of [
    Number.NaN,
    Infinity,
    -Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    1.5,
    0,
    Date.now() - 1,
  ]) {
    expiresAt = invalid;
    await expect(client?.claimSession()).rejects.toThrow('Invalid local session claim');
  }
});

const fakeBackend = async (f: Awaited<ReturnType<typeof fixture>>, expiry: () => unknown) => {
  await mkdir(f.runtime, { mode: 0o700 });

  const instanceId = 'e'.repeat(64);
  const socket = join(f.runtime, `${instanceId.slice(0, 24)}.sock`);

  const server = Bun.serve({
    unix: socket,
    fetch: async (request) => {
      const value: unknown = await request.json();

      if (typeof value !== 'object' || value === null) {
        return new Response(null, { status: 400 });
      }

      return Response.json({ ...value, claim: 'fixture-claim', expiresAt: expiry() });
    },
  });

  cleanup.push(() => server.stop(true));
  await chmod(socket, 0o600);
  await writeFile(
    join(f.runtime, 'backend.json'),
    JSON.stringify({
      version: 1,
      instanceId,
      token: 'f'.repeat(64),
      pid: process.pid,
      database: f.database,
      origin: f.origin,
    }),
    { mode: 0o600 },
  );
};

it('rejects missing, malformed, unsafe, or expired expiry values at the client boundary', async () => {
  const f = await fixture();
  const actualExpiry = Date.now() + 30_000;
  let expiresAt: unknown = actualExpiry;

  await fakeBackend(f, () => expiresAt);

  const client = await connectBackend(f);

  expect(client).toBeDefined();
  expect(await client?.claimSession()).toEqual({ claim: 'fixture-claim', expiresAt: actualExpiry });

  for (const invalid of [
    undefined,
    null,
    '9999999999999',
    true,
    {},
    Number.NaN,
    Infinity,
    -Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    Date.now() + 10_000.5,
    0,
    Date.now() - 1,
  ]) {
    expiresAt = invalid;
    await expect(client?.claimSession()).rejects.toThrow('invalid session claim');
  }
});
