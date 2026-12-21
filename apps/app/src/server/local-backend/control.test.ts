import { afterEach, expect, it } from 'bun:test';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';

import { connectBackend, startBackendControl } from './control';
import { fixtureServices } from './control.fixture';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) {
    await close();
  }
});

type FixtureState = {
  owner: boolean;
  blocked: boolean;
  stopped: number;
  closed: number;
  closing: ReturnType<typeof Promise.withResolvers<void>>;
  claims: number;
};

const fixtureInput = (
  root: string,
  database: string,
  origin: string,
  expiresAt: number,
  state: FixtureState,
) => ({
  ...fixtureServices,
  root,
  database,
  origin,
  assertOwner: async () => {
    if (!state.owner) {
      throw new Error('Not the exclusive profile owner.');
    }
  },
  issueClaim: async () => ({ claim: `fixture-claim-${++state.claims}`, expiresAt }),
  shutdown: async () => {
    if (state.blocked) {
      throw new Error('Fixture drain is blocked.');
    }

    state.stopped += 1;
  },
  closed: () => {
    state.closed += 1;
    state.closing.resolve();
  },
});

const savedDescriptor = (runtime: string, descriptor: string) => async () => {
  const value: {
    version: number;
    instanceId: string;
    pid: number;
    database: string;
    origin: string;
    token: string;
  } = JSON.parse(await readFile(descriptor, 'utf8'));

  return { ...value, socket: join(runtime, `${value.instanceId.slice(0, 24)}.sock`) };
};

const claimPoster =
  (root: string, saved: ReturnType<typeof savedDescriptor>) =>
  async (overrides: Record<string, unknown> = {}, token?: string, body?: string) => {
    const d = await saved();
    const { token: capability, socket, ...identity } = d;

    return fetch('http://localhost/claim', {
      unix: socket,
      method: 'POST',
      headers: { authorization: `Bearer ${token ?? capability}` },
      body: body ?? JSON.stringify({ ...identity, root, challenge: 'a'.repeat(64), ...overrides }),
    });
  };

const fixture = async () => {
  const root = await realpath(await mkdtemp('/tmp/pbc-'));
  const database = join(root, 'state.sqlite');
  const runtime = join(root, 'runtime');
  const descriptor = join(runtime, 'backend.json');
  const expiresAt = Date.now() + 30_000;
  const http = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('fixture') });

  const state: FixtureState = {
    owner: true,
    blocked: false,
    stopped: 0,
    closed: 0,
    closing: Promise.withResolvers(),
    claims: 0,
  };

  cleanup.push(async () => {
    await http.stop(true);
    await rm(root, { recursive: true, force: true });
  });

  const input = fixtureInput(root, database, `http://127.0.0.1:${http.port}`, expiresAt, state);

  const start = async () => {
    const control = await startBackendControl(input);

    cleanup.push(control.close);

    return control;
  };

  const saved = savedDescriptor(runtime, descriptor);

  return {
    root,
    database,
    runtime,
    descriptor,
    expiresAt,
    input,
    start,
    saved,
    post: claimPoster(root, saved),
    loseOwnership: () => {
      state.owner = false;
    },
    block: () => {
      state.blocked = true;
    },
    unblock: () => {
      state.blocked = false;
    },
    stopped: () => state.stopped,
    closed: () => state.closed,
    closing: state.closing.promise,
    claims: () => state.claims,
  };
};

it('verifies the private Unix endpoint, shares claims, and never stops on client disconnect', async () => {
  const f = await fixture();

  await f.start();

  const a = await connectBackend(f);
  const b = await connectBackend(f);

  expect(a).toBeDefined();
  expect(a?.origin).toBe(f.input.origin);
  expect(a?.instanceId).toBe(b?.instanceId);
  expect(await a?.claimSession()).toEqual({ claim: 'fixture-claim-1', expiresAt: f.expiresAt });
  expect(await b?.claimSession()).toEqual({ claim: 'fixture-claim-2', expiresAt: f.expiresAt });
  expect(f.stopped()).toBe(0);
  expect((await lstat(f.runtime)).mode & 0o777).toBe(0o700);
  expect((await lstat(f.descriptor)).mode & 0o777).toBe(0o600);
  expect((await lstat((await f.saved()).socket)).mode & 0o777).toBe(0o600);
  expect(await lstat(f.database).catch(() => undefined)).toBeUndefined();
});

it('tells clients which build the backend runs, and leaves it out when unknown', async () => {
  const f = await fixture();
  const control = await startBackendControl({ ...f.input, build: '0.3.0 (abc123def)' });

  expect((await connectBackend(f))?.build).toBe('0.3.0 (abc123def)');
  await control.close();
  await f.start();
  expect(await connectBackend(f)).not.toHaveProperty('build');
});

it('does not adopt an arbitrary HTTP server or open a database when proof is absent', async () => {
  const f = await fixture();

  expect(await connectBackend(f)).toBeUndefined();
  expect(await lstat(f.database).catch(() => undefined)).toBeUndefined();
  expect(await lstat(f.runtime).catch(() => undefined)).toBeUndefined();
});

it('rejects a second live owner without overwriting the first capability', async () => {
  const f = await fixture();

  await f.start();

  const before = await readFile(f.descriptor, 'utf8');

  await expect(startBackendControl(f.input)).rejects.toThrow('already owns');
  expect(await readFile(f.descriptor, 'utf8')).toBe(before);
  expect(await (await connectBackend(f))?.claimSession()).toEqual({
    claim: 'fixture-claim-1',
    expiresAt: f.expiresAt,
  });
});

it('refuses startup and requests when exclusive database ownership is lost', async () => {
  const f = await fixture();

  await f.start();

  const client = await connectBackend(f);

  f.loseOwnership();
  await expect(startBackendControl(f.input)).rejects.toThrow('exclusive profile owner');
  await expect(client?.claimSession()).rejects.toThrow('exclusive profile owner');
  await expect(client?.shutdown()).rejects.toThrow('exclusive profile owner');
  expect(f.claims()).toBe(0);
  expect(f.stopped()).toBe(0);
});

it('requires the exact bearer token, protocol, PID, profile, origin, and bounded JSON', async () => {
  const f = await fixture();

  await f.start();
  expect((await f.post({}, 'x'.repeat(64))).status).toBe(403);

  for (const mismatch of [
    { version: 2 },
    { pid: process.pid + 1 },
    { root: '/tmp/other' },
    { database: '/tmp/other.sqlite' },
    { origin: 'http://127.0.0.1:1' },
    { instanceId: 'b'.repeat(64) },
    { challenge: 'invalid' },
  ]) {
    expect((await f.post(mismatch)).status).toBe(409);
  }

  expect((await f.post({}, undefined, '{')).status).toBe(400);
  expect((await f.post({}, undefined, 'x'.repeat(9000))).status).toBeGreaterThanOrEqual(400);
  expect(f.claims()).toBe(0);
});

it('keeps proof and control available after a failed drain, then flushes successful shutdown', async () => {
  const f = await fixture();

  const control = await f.start();
  const client = await connectBackend(f);
  const before = await readFile(f.descriptor, 'utf8');

  f.block();
  await expect(client?.shutdown()).rejects.toThrow('blocked');
  expect(await readFile(f.descriptor, 'utf8')).toBe(before);
  expect(await (await connectBackend(f))?.claimSession()).toEqual({
    claim: 'fixture-claim-1',
    expiresAt: f.expiresAt,
  });
  expect(f.closed()).toBe(0);
  f.unblock();
  await client?.shutdown();
  expect(f.stopped()).toBe(1);
  await f.closing;
  expect(f.closed()).toBe(1);
  await control.close();
  expect(await lstat(f.descriptor).catch(() => undefined)).toBeUndefined();
});

it('cleans only a stale own record after ownership verification, including a missing socket', async () => {
  const f = await fixture();

  await mkdir(f.runtime, { mode: 0o700 });

  const stale = {
    version: 1,
    instanceId: 'c'.repeat(64),
    pid: process.pid,
    database: f.database,
    origin: f.input.origin,
    token: 'd'.repeat(64),
  };

  await writeFile(f.descriptor, JSON.stringify(stale), { mode: 0o600 });
  expect(await connectBackend(f)).toBeUndefined();
  await f.start();
  expect((await f.saved()).instanceId).not.toBe(stale.instanceId);
});

it('cleans a refused stale socket without killing or adopting a listener', async () => {
  const f = await fixture();

  await mkdir(f.runtime, { mode: 0o700 });

  const instanceId = 'c'.repeat(64);
  const path = join(f.runtime, `${instanceId.slice(0, 24)}.sock`);
  const retired = join(f.runtime, 'retired.sock');
  const server = Bun.serve({ unix: retired, fetch: () => new Response('retired') });

  await rename(retired, path);
  await server.stop(true);
  await chmod(path, 0o600);
  await writeFile(
    f.descriptor,
    JSON.stringify({
      version: 1,
      instanceId,
      pid: process.pid,
      database: f.database,
      origin: f.input.origin,
      token: 'd'.repeat(64),
    }),
    { mode: 0o600 },
  );
  expect(await connectBackend(f)).toBeUndefined();
  await f.start();
  expect(await lstat(path).catch(() => undefined)).toBeUndefined();
});

it('never cleans up a live foreign Unix listener or trusts its HTTP response', async () => {
  const f = await fixture();

  await mkdir(f.runtime, { mode: 0o700 });

  const instanceId = 'c'.repeat(64);
  const socket = join(f.runtime, `${instanceId.slice(0, 24)}.sock`);
  const foreign = Bun.serve({ unix: socket, fetch: () => Response.json({ ok: true }) });

  cleanup.push(() => foreign.stop(true));
  await chmod(socket, 0o600);
  await writeFile(
    f.descriptor,
    JSON.stringify({
      version: 1,
      instanceId,
      pid: process.pid,
      database: f.database,
      origin: f.input.origin,
      token: 'd'.repeat(64),
    }),
    { mode: 0o600 },
  );

  const before = await readFile(f.descriptor, 'utf8');

  await expect(connectBackend(f)).rejects.toThrow('identity');
  await expect(startBackendControl(f.input)).rejects.toThrow('identity');
  expect(await readFile(f.descriptor, 'utf8')).toBe(before);
  expect((await lstat(socket)).isSocket()).toBe(true);
});

it('fails closed for malformed, oversize, foreign-profile, and insecure descriptors', async () => {
  const f = await fixture();
  const control = await f.start();
  const original = await readFile(f.descriptor, 'utf8');

  for (const text of ['{', 'x'.repeat(5000), original.replace(f.database, '/tmp/other.sqlite')]) {
    await writeFile(f.descriptor, text);
    await expect(connectBackend(f)).rejects.toThrow();
    await expect(startBackendControl(f.input)).rejects.toThrow();
  }

  await writeFile(f.descriptor, original);
  await chmod(f.descriptor, 0o644);
  await expect(connectBackend(f)).rejects.toThrow('unsafe');
  await chmod(f.descriptor, 0o600);
  await control.close();
});

it('rejects symlinked root, runtime, database, descriptor, and socket paths', async () => {
  const f = await fixture();

  await symlink(f.root, `${f.root}-link`);
  cleanup.push(() => unlink(`${f.root}-link`));
  await expect(connectBackend({ root: `${f.root}-link` })).rejects.toThrow();
  await symlink(join(f.root, 'missing'), f.database);
  await expect(connectBackend(f)).rejects.toThrow();
  await unlink(f.database);
  await mkdir(join(f.root, 'other'), { mode: 0o700 });
  await symlink(join(f.root, 'other'), f.runtime);
  await expect(connectBackend(f)).rejects.toThrow();
  await unlink(f.runtime);

  const control = await f.start();
  const saved = await f.saved();

  await rename(f.descriptor, `${f.descriptor}.original`);
  await symlink(`${f.descriptor}.original`, f.descriptor);
  await expect(connectBackend(f)).rejects.toThrow();
  await unlink(f.descriptor);
  await rename(`${f.descriptor}.original`, f.descriptor);
  await rename(saved.socket, `${saved.socket}.original`);
  await symlink(`${saved.socket}.original`, saved.socket);
  await expect(connectBackend(f)).rejects.toThrow();
  await unlink(saved.socket);
  await rename(`${saved.socket}.original`, saved.socket);
  await control.close();
});

it('preserves foreign replacement socket and descriptor instead of letting Bun.stop unlink them', async () => {
  const f = await fixture();
  const control = await f.start();
  const saved = await f.saved();

  await rename(saved.socket, `${saved.socket}.original`);
  await writeFile(saved.socket, 'foreign replacement', { mode: 0o600 });
  await expect(Promise.resolve().then(control.close)).rejects.toThrow('replaced');
  expect(await readFile(saved.socket, 'utf8')).toBe('foreign replacement');
  await unlink(saved.socket);
  await rename(`${saved.socket}.original`, saved.socket);
  await rename(f.descriptor, `${f.descriptor}.original`);
  await writeFile(f.descriptor, 'foreign descriptor', { mode: 0o600 });
  await expect(Promise.resolve().then(control.close)).rejects.toThrow('replaced');
  expect(await readFile(f.descriptor, 'utf8')).toBe('foreign descriptor');
  await unlink(f.descriptor);
  await rename(`${f.descriptor}.original`, f.descriptor);
  await control.close();
});
