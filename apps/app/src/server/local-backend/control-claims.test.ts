import { expect, it, onTestFinished } from 'bun:test';
import { chmod, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { connectBackend } from './control';
import { startControlFixture, temporaryBackend, writeDescriptor } from './control.fixture';

it('preserves the issuer expiry and refuses invalid or expired issuer claims', async () => {
  const actualExpiry = Date.now() + 30_000;
  let expiresAt = actualExpiry;

  const { client } = await startControlFixture({
    issueClaim: async () => ({ claim: 'fixture-claim', expiresAt }),
  });

  expect(await client.claimSession()).toEqual({ claim: 'fixture-claim', expiresAt: actualExpiry });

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
    await expect(client.claimSession()).rejects.toThrow('Invalid local session claim');
  }
});

const fakeBackend = async (
  f: Awaited<ReturnType<typeof temporaryBackend>>,
  expiry: () => unknown,
) => {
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

  onTestFinished(() => server.stop(true));
  await chmod(socket, 0o600);
  await writeDescriptor(f, instanceId);
};

it('rejects missing, malformed, unsafe, or expired expiry values at the client boundary', async () => {
  const f = await temporaryBackend();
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
