import { expect, test } from 'bun:test';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { createSharingRuntime } from '~/server/sharing/sharing-runtime';

import { connectBackend, startBackendControl } from './control';
import { fixtureServices } from './control.fixture';

const options = {
  address: '10.0.1.10',
  certificateFile: '/fixture/cert.pem',
  privateKeyFile: '/fixture/key.pem',
};

const sharingFixture = async () => {
  const root = await realpath(await mkdtemp('/tmp/pbs-'));
  const database = join(root, 'state.sqlite');
  const state = { passwordConfigured: false, owned: true, failClose: true, starts: 0 };

  const sharing = createSharingRuntime({
    root,
    privateOrigin: 'http://127.0.0.1:3141',
    assertOwner: async () => {
      if (!state.owned) throw new Error('not owner');
    },
    metadata: async () => ({ passwordConfigured: state.passwordConfigured }),
    issue: async () => {
      throw new Error('These shares bring their own certificate files.');
    },
    start: async (input) => {
      expect(input.passwordConfigured).toBe(true);
      expect(input.root).toBe(root);
      state.starts++;

      return {
        url: 'https://visor.local:3141',
        fingerprint: 'AA:BB',
        status: () => 'advertising',
        siteHost: () => ({ address: '192.168.1.20', hostname: 'visor.local' }),
        close: async () => {
          if (state.failClose) throw new Error('cleanup failed');
        },
      };
    },
  });

  const control = await startBackendControl({
    ...fixtureServices,
    root,
    database,
    origin: 'http://127.0.0.1:3141',
    assertOwner: async () => {
      if (!state.owned) throw new Error('not owner');
    },
    issueClaim: async () => ({ claim: 'fixture', expiresAt: Date.now() + 30_000 }),
    sharing,
    shutdown: async () => {
      await sharing.close();
      state.owned = false;
    },
  });

  return { root, state, sharing, control };
};

const expectRawSharingRpcsDenied = async (root: string) => {
  const descriptor: { instanceId: string; token: string } = JSON.parse(
    await readFile(join(root, 'runtime/backend.json'), 'utf8'),
  );

  const socket = join(root, 'runtime', `${descriptor.instanceId.slice(0, 24)}.sock`);

  for (const [action, extra] of [
    ['share', { options: { ...options, passwordConfigured: true } }],
    ['share', { options: { ...options, assertOwner: 'execute' } }],
    ['share', { options: { ...options, certificateFile: 'relative' } }],
    ['unshare', { options }],
    ['sharing-status', { passwordConfigured: true }],
  ] as const) {
    const response = await fetch(`http://localhost/${action}`, {
      unix: socket,
      method: 'POST',
      headers: { authorization: `Bearer ${descriptor.token}` },
      body: JSON.stringify({
        ...descriptor,
        token: undefined,
        root,
        challenge: 'a'.repeat(64),
        ...extra,
      }),
    });

    expect(response.ok).toBe(false);
  }
};

test('private control validates sharing RPCs and preserves discovery/ownership after failed cleanup', async () => {
  const { root, state, sharing, control } = await sharingFixture();

  try {
    const client = await connectBackend({ root });

    expect(client).toBeDefined();

    if (!client) throw new Error('missing client');

    expect(await client.sharingStatus()).toEqual({ state: 'off' });
    await expect(client.share(options)).rejects.toThrow('Configure an owner password');
    state.passwordConfigured = true;
    await expectRawSharingRpcsDenied(root);
    expect(state.starts).toBe(0);
    expect(await client.share(options)).toEqual({
      state: 'advertising',
      url: 'https://visor.local:3141',
    });
    expect(await client.share(options)).toEqual({
      state: 'advertising',
      url: 'https://visor.local:3141',
    });
    await expect(client.share({ ...options, address: '10.0.1.11' })).rejects.toThrow(
      'Disable the current LAN sharing resource',
    );
    expect(state.starts).toBe(1);
    await expect(client.unshare()).rejects.toThrow();
    await expect(client.shutdown()).rejects.toThrow();
    expect(state.owned).toBe(true);
    expect(await Bun.file(join(root, 'runtime/backend.json')).exists()).toBe(true);
    expect(await client.sharingStatus()).toEqual({
      state: 'advertising',
      url: 'https://visor.local:3141',
    });
    state.failClose = false;
    expect(await client.unshare()).toEqual({ state: 'off' });
  } finally {
    state.failClose = false;
    await sharing.close();
    await control.close();
    await rm(root, { recursive: true, force: true });
  }
});
