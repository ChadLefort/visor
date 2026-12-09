import { afterEach, expect, it } from 'bun:test';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';

import { connectBackend, startBackendControl } from './control';
import { safeStat } from './control-files';
import { fixtureServices } from './control.fixture';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) {
    await close();
  }
});

const fixture = async () => {
  const root = await realpath(await mkdtemp('/tmp/pbs-'));
  const database = join(root, 'state.sqlite');
  const runtime = join(root, 'runtime');
  const descriptor = join(runtime, 'backend.json');
  const expiresAt = Date.now() + 30_000;
  const http = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('fixture') });

  cleanup.push(async () => {
    await http.stop(true);
    await rm(root, { recursive: true, force: true });
  });

  const input = {
    ...fixtureServices,
    root,
    database,
    origin: `http://127.0.0.1:${http.port}`,
    assertOwner: async () => {},
    issueClaim: async () => ({ claim: 'fixture-only', expiresAt }),
    shutdown: async () => {},
  };

  return { root, database, runtime, descriptor, expiresAt, input };
};

it('refuses foreign UIDs and insecure root/runtime directories', async () => {
  const f = await fixture();
  const stat = await lstat(f.root);

  expect(() => safeStat(stat, stat.uid + 1, 'directory')).toThrow('unsafe');
  await chmod(f.root, 0o755);
  await expect(connectBackend(f)).rejects.toThrow('unsafe');
  await chmod(f.root, 0o700);
  await mkdir(f.runtime, { mode: 0o755 });
  await expect(connectBackend(f)).rejects.toThrow('unsafe');
});

it('requires loopback origins and ownership before making any control files', async () => {
  const f = await fixture();

  await expect(
    startBackendControl({ ...f.input, origin: 'http://192.0.2.1:3141' }),
  ).rejects.toThrow('loopback');
  await expect(
    startBackendControl({
      ...f.input,
      assertOwner: async () => {
        throw new Error('Not owner');
      },
    }),
  ).rejects.toThrow('Not owner');
  expect(await lstat(f.runtime).catch(() => undefined)).toBeUndefined();
});

it('publishes only one descriptor when two owner starts race', async () => {
  const f = await fixture();

  const results = await Promise.allSettled([
    startBackendControl(f.input),
    startBackendControl(f.input),
  ]);

  for (const result of results) {
    if (result.status === 'fulfilled') {
      cleanup.push(result.value.close);
    }
  }

  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(await (await connectBackend(f))?.claimSession()).toEqual({
    claim: 'fixture-only',
    expiresAt: f.expiresAt,
  });
});

it('concurrent discovery sees only absent or complete, ready control proof during publication', async () => {
  const f = await fixture();
  let starting = true;

  const startup = startBackendControl(f.input)
    .then((control) => {
      cleanup.push(control.close);

      return control;
    })
    .finally(() => {
      starting = false;
    });

  // Claims are collected and checked once, so the test makes the same assertions every run.
  const claims: unknown[] = [];
  let duringStartup = 0;

  const discover = async () => {
    do {
      const client = await connectBackend(f);

      if (starting) duringStartup++;

      if (client) claims.push(await client.claimSession());
    } while (starting);
  };

  await Promise.all([startup, ...Array.from({ length: 16 }, discover)]);
  expect(duringStartup).toBeGreaterThan(0);
  expect(
    claims.every((claim) =>
      Bun.deepEquals(claim, { claim: 'fixture-only', expiresAt: f.expiresAt }),
    ),
  ).toBe(true);
  expect(await (await connectBackend(f))?.claimSession()).toEqual({
    claim: 'fixture-only',
    expiresAt: f.expiresAt,
  });
});

it('refuses a descriptor installed during final ownership verification and removes its own temp', async () => {
  const f = await fixture();
  let assertions = 0;

  await expect(
    startBackendControl({
      ...f.input,
      assertOwner: async () => {
        assertions += 1;

        if (assertions === 2) {
          await writeFile(f.descriptor, 'foreign descriptor', { mode: 0o600 });
        }
      },
    }),
  ).rejects.toThrow('refusing to replace');
  expect(await readFile(f.descriptor, 'utf8')).toBe('foreign descriptor');
  expect(await readdir(f.runtime)).toEqual(['backend.json']);
});

it('preserves a foreign replacement of its private unpublished temp', async () => {
  const f = await fixture();
  let assertions = 0;
  let replacement: string | undefined;

  await expect(
    startBackendControl({
      ...f.input,
      assertOwner: async () => {
        assertions += 1;

        if (assertions !== 2) {
          return;
        }

        const temporary = (await readdir(f.runtime)).find((name) => name.endsWith('.tmp'));

        if (!temporary) {
          throw new Error('Missing unpublished fixture descriptor.');
        }

        replacement = join(f.runtime, temporary);
        await rename(replacement, `${replacement}.owned`);
        await writeFile(replacement, 'foreign temporary file', { mode: 0o600 });
      },
    }),
  ).rejects.toThrow('unsafe or changed');

  if (!replacement) {
    throw new Error('Fixture did not replace the temporary descriptor.');
  }

  expect(await readFile(replacement, 'utf8')).toBe('foreign temporary file');
  expect(await lstat(f.descriptor).catch(() => undefined)).toBeUndefined();
});

it('cleans up an unpublished endpoint if ownership is lost before publication', async () => {
  const f = await fixture();
  let assertions = 0;

  await expect(
    startBackendControl({
      ...f.input,
      assertOwner: async () => {
        assertions += 1;

        if (assertions > 1) {
          throw new Error('Ownership lost');
        }
      },
    }),
  ).rejects.toThrow('Ownership lost');
  expect(await connectBackend(f)).toBeUndefined();
});

it('never removes a stale descriptor when exclusive ownership is denied', async () => {
  const f = await fixture();

  await mkdir(f.runtime, { mode: 0o700 });

  const text = JSON.stringify({
    version: 1,
    instanceId: 'a'.repeat(64),
    token: 'b'.repeat(64),
    pid: process.pid,
    database: f.database,
    origin: f.input.origin,
  });

  await writeFile(f.descriptor, text, { mode: 0o600 });
  await expect(
    startBackendControl({
      ...f.input,
      assertOwner: async () => {
        throw new Error('Not owner');
      },
    }),
  ).rejects.toThrow('Not owner');
  expect(await readFile(f.descriptor, 'utf8')).toBe(text);
});

it('rejects a challenge mismatch or denial from an otherwise matching endpoint', async () => {
  const f = await fixture();

  await mkdir(f.runtime, { mode: 0o700 });

  const instanceId = 'a'.repeat(64);
  const socket = join(f.runtime, `${instanceId.slice(0, 24)}.sock`);
  let denied = false;
  let oversized = false;

  const server = Bun.serve({
    unix: socket,
    fetch: async (request) => {
      if (oversized) {
        return new Response('x'.repeat(9000));
      }

      const value: unknown = await request.json();

      if (typeof value !== 'object' || value === null || !('challenge' in value)) {
        return new Response(null, { status: 400 });
      }

      return Response.json(
        { ...value, challenge: denied ? value.challenge : 'b'.repeat(64) },
        {
          status: denied ? 403 : 200,
        },
      );
    },
  });

  cleanup.push(() => server.stop(true));
  await chmod(socket, 0o600);
  await writeFile(
    f.descriptor,
    JSON.stringify({
      version: 1,
      instanceId,
      token: 'b'.repeat(64),
      pid: process.pid,
      database: f.database,
      origin: f.input.origin,
    }),
    { mode: 0o600 },
  );
  await expect(connectBackend(f)).rejects.toThrow('identity');
  denied = true;
  await expect(connectBackend(f)).rejects.toThrow('denied');
  await expect(startBackendControl(f.input)).rejects.toThrow('denied');
  oversized = true;
  await expect(connectBackend(f)).rejects.toThrow('too large');
});
