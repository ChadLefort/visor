import { expect, test } from 'bun:test';

import type { LanSharingResource, startLanSharing } from './sharing';
import { LanSharingCleanupError } from './sharing';
import { createSharingRuntime } from './sharing-runtime';
import { parseSharingOptions, parseSharingStatus } from './sharing-schemas';

const options = {
  address: '10.0.1.10',
  certificateFile: '/fixture/cert.pem',
  privateKeyFile: '/fixture/key.pem',
};

const url = 'https://visor.local:3141';

const deferred = () => {
  let resolve = () => {};

  const promise = new Promise<void>((done) => {
    resolve = done;
  });

  return { promise, resolve };
};

const fixture = (start?: typeof startLanSharing) => {
  let owner = true;
  let passwordConfigured = false;
  let closes = 0;
  let failClose = false;
  const inputs: Parameters<typeof startLanSharing>[0][] = [];

  const resource: LanSharingResource = {
    url,
    fingerprint: 'AA:BB',
    status: () => 'advertising',
    siteHost: () => ({ address: '192.168.1.20', hostname: 'visor.local' }),
    close: async () => {
      closes++;

      if (failClose) throw new Error('fixture cleanup failed');
    },
  };

  const runtime = createSharingRuntime({
    root: '/fixture/profile',
    privateOrigin: 'http://127.0.0.1:3141',
    assertOwner: async () => {
      if (!owner) throw new Error('not owner');
    },
    metadata: async () => ({ passwordConfigured }),
    issue: async () => {
      throw new Error('These shares bring their own certificate files.');
    },
    start:
      start ??
      (async (input) => {
        inputs.push(input);

        return resource;
      }),
  });

  return {
    runtime,
    resource,
    inputs,
    closes: () => closes,
    password: () => {
      passwordConfigured = true;
    },
    loseOwner: () => {
      owner = false;
    },
    fail: () => {
      failClose = true;
    },
    recover: () => {
      failClose = false;
    },
  };
};

test('sharing is off until explicitly enabled with current owner password metadata', async () => {
  const f = fixture();

  expect(f.runtime.status()).toEqual({ state: 'off' });
  expect(f.inputs).toHaveLength(0);
  await expect(f.runtime.share(options)).rejects.toThrow('password');
  f.password();
  expect(await f.runtime.share(options)).toEqual({ state: 'advertising', url });
  expect(f.runtime.options()).toEqual({ ...options, hostname: 'visor.local' });
  expect(f.inputs[0]).toMatchObject({
    ...options,
    root: '/fixture/profile',
    privateOrigin: 'http://127.0.0.1:3141',
    passwordConfigured: true,
  });
  expect(await f.runtime.share(options)).toEqual({ state: 'advertising', url });
  await expect(f.runtime.share({ ...options, address: '10.0.1.11' })).rejects.toThrow('Disable');
  expect(f.inputs).toHaveLength(1);
  expect(await f.runtime.unshare()).toEqual({ state: 'off' });
  expect(f.closes()).toBe(1);
  expect(f.runtime.options()).toBeUndefined();
  f.loseOwner();
  await expect(f.runtime.share(options)).rejects.toThrow('not owner');
});

test('unshare and shutdown wait for pending startup and shutdown blocks queued/new sharing', async () => {
  const entered = deferred();
  const release = deferred();
  let closes = 0;

  const f = fixture(async () => {
    entered.resolve();
    await release.promise;

    return {
      url,
      fingerprint: 'AA:BB',
      status: () => 'advertising',
      siteHost: () => ({ address: '192.168.1.20', hostname: 'visor.local' }),
      close: async () => {
        closes++;
      },
    };
  });

  f.password();

  const sharing = f.runtime.share(options);

  await entered.promise;

  const unsharing = f.runtime.unshare();
  const queued = f.runtime.share(options);
  const rejected = queued.catch((error: unknown) => error);
  const closing = f.runtime.close();

  await expect(f.runtime.share(options)).rejects.toThrow('shutting down');
  expect(closes).toBe(0);
  release.resolve();
  await sharing;
  await unsharing;
  expect(await rejected).toBeInstanceOf(Error);
  expect(((await rejected) as Error).message).toContain('shutting down');
  await closing;
  expect(closes).toBe(1);
  expect(f.runtime.status()).toEqual({ state: 'off' });
});

test('failed cleanup retains the resource, including failed startup cleanup handles', async () => {
  const f = fixture();

  f.password();
  await f.runtime.share(options);
  f.fail();
  await expect(f.runtime.unshare()).rejects.toThrow('cleanup failed');
  await expect(f.runtime.close()).rejects.toThrow('cleanup failed');
  expect(f.runtime.status()).toEqual({ state: 'advertising', url });
  f.recover();
  await f.runtime.close();
  expect(f.runtime.status()).toEqual({ state: 'off' });

  const g = fixture(async () => {
    throw new LanSharingCleanupError(f.resource);
  });

  g.password();
  await expect(g.runtime.share(options)).rejects.toBeInstanceOf(LanSharingCleanupError);
  expect(g.runtime.status()).toEqual({ state: 'advertising', url });
  await expect(g.runtime.share(options)).rejects.toThrow('Disable');
  await g.runtime.close();
});

test('sharing again replaces a resource that failed, unless it cannot close', async () => {
  let state: 'advertising' | 'failed' = 'advertising';
  let starts = 0;
  let closes = 0;
  let failClose = false;

  const f = fixture(async () => {
    starts++;
    state = 'advertising';

    return {
      url,
      fingerprint: 'AA:BB',
      status: () => state,
      siteHost: () => ({ address: '192.168.1.20', hostname: 'visor.local' }),
      close: async () => {
        closes++;

        if (failClose) throw new Error('fixture cleanup failed');
      },
    };
  });

  f.password();
  await f.runtime.share(options);
  state = 'failed';
  expect(await f.runtime.share(options)).toEqual({ state: 'advertising', url });
  expect([starts, closes]).toEqual([2, 1]);

  state = 'failed';
  expect(await f.runtime.share({ ...options, address: '10.0.1.11' })).toEqual({
    state: 'advertising',
    url,
  });
  expect(f.runtime.options()?.address).toBe('10.0.1.11');

  state = 'failed';
  failClose = true;
  await expect(f.runtime.share(options)).rejects.toThrow('cleanup failed');
  expect(f.runtime.status()).toEqual({ state: 'failed', url });
  expect(starts).toBe(3);
});

test('wire sharing options and status reject authority, callbacks, unsafe paths and URLs', () => {
  expect(parseSharingOptions(options).hostname).toBe('visor.local');

  for (const value of [
    null,
    {},
    { ...options, passwordConfigured: true },
    { ...options, assertOwner: () => {} },
    { ...options, address: '127.0.0.1' },
    { ...options, certificateFile: 'relative' },
    { ...options, privateKeyFile: '/x\n' },
    { ...options, hostname: 'example.com' },
    { ...options, hostname: 'a.b.local' },
    { ...options, certificateFile: `/${'x'.repeat(2048)}` },
  ]) {
    expect(() => parseSharingOptions(value)).toThrow();
  }

  for (const value of [
    { state: 'advertising', url: 'https://secret@visor.local:3141' },
    { state: 'advertising', url: `${url}/claim?token=secret` },
    { state: 'off', token: 'secret' },
    { state: 'wat', url },
  ]) {
    expect(() => parseSharingStatus(value)).toThrow();
  }
});
