import { afterEach, expect, test } from 'bun:test';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { LINK_SYNC_PATH } from '@visor/shared/link/link';
import { isApiPath } from '@visor/shared/navigation/web-shell';

import { clientAssetResponse } from '~/lib/http/client-assets.server';
import { securityHeaders } from '~/lib/http/response.server';
import { hashKey } from '~/server/auth/key-hash';
import type { PreparedLocalProfile } from '~/server/auth/profiles/prepared-profile';
import { prepareSharedProfile } from '~/server/auth/profiles/shared-profile';
import { rejectUntrustedRequest } from '~/server/auth/request-policy';
import { openOwnedStore } from '~/server/database/owned-store';
import { framePageResponse } from '~/server/frame/page';

import { startDesktopApplication } from './application';
import type { DesktopServerEntry } from './application';

const cleanups: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

type FixtureState = {
  calls: string[];
  profile: PreparedLocalProfile | undefined;
  hook: () => void | Promise<void>;
  closing: Promise<void> | undefined;
  failClose: boolean;
};

const fixtureEntry = (state: FixtureState): DesktopServerEntry => ({
  rejectUntrustedRequest,
  securityHeaders,
  clientAssetResponse,
  framePageResponse,
  isApiPath,
  default: { fetch: () => new Response('production handler') },
  startRuntime: async (input) => {
    expect(input.profile === state.profile).toBe(true);
    expect(input.backendRoot).toBe(state.profile?.store.path.replace(/\/state\.sqlite$/, ''));
    await expect(openOwnedStore({ database: input.profile.store.path })).rejects.toThrow();
    state.calls.push('runtime');
  },
  getRuntimeConfig: () => {
    if (!state.profile) throw new Error('Profile missing.');

    return state.profile.configuration;
  },
  bindRuntimeListener: async (bind) => {
    state.calls.push('bind');

    return bind();
  },
  onRuntimeClose: (callback) => {
    state.calls.push('hook');
    state.hook = callback;
  },
  closeRuntime: () =>
    (state.closing ??= (async () => {
      state.calls.push('close');
      await state.hook();

      if (state.failClose) throw new Error('fixture drain failed');

      await state.profile?.close();
      state.calls.push('release');
    })()),
  enableRuntimeRestart: () => {},
  runtimeEnded: () => new Promise(() => {}),
});

const fixturePrepareProfile =
  (state: FixtureState): Parameters<typeof startDesktopApplication>[1]['prepareProfile'] =>
  async ({ profilePath, onCompromised }) => {
    state.calls.push('profile');

    const profile = await prepareSharedProfile(
      { root: profilePath, onCompromised },
      {
        owner: () => ({ username: 'fixture.owner', name: 'Fixture Owner' }),
        identity: async () => ({ uid: process.getuid?.() ?? 0, device: hashKey('fixture Mac') }),
      },
    );

    state.profile = profile;
    cleanups.push(profile.close);

    return profile;
  };

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-desktop-application-'));

  cleanups.push(() => rm(root, { recursive: true, force: true }));

  const state: FixtureState = {
    calls: [],
    profile: undefined,
    hook: () => {},
    closing: undefined,
    failClose: false,
  };

  return {
    root,
    options: { resourcesPath: join(root, 'resources'), profilePath: join(root, 'private') },
    entry: fixtureEntry(state),
    prepareProfile: fixturePrepareProfile(state),
    calls: state.calls,
    profile: () => {
      if (!state.profile) throw new Error('Profile missing.');

      return state.profile;
    },
    failClose: () => {
      state.failClose = true;
    },
  };
};

type Fixture = Awaited<ReturnType<typeof fixture>>;

const startServingAssets = async (f: Fixture) => {
  const assets = join(f.options.resourcesPath, 'client/assets');

  await mkdir(assets, { recursive: true });
  await writeFile(join(assets, 'fixture.js'), 'fixture');
  let fetch: ((request: Request) => Promise<Response>) | undefined;

  const app = await startDesktopApplication(f.options, {
    prepareProfile: f.prepareProfile,
    loadServer: async () => f.entry,
    listen: (options) => {
      expect(f.calls.slice(0, 2).toSorted()).toEqual(['hook', 'profile']);
      expect(f.calls.slice(2)).toEqual(['runtime', 'bind']);
      expect(options).toMatchObject({ hostname: '127.0.0.1', port: 3141 });
      fetch = (request) => options.fetch(request, { requestIP: () => ({ address: '127.0.0.1' }) });

      return {
        stop: async () => {
          f.calls.push('stop');
        },
      };
    },
  });

  const request = async (path: string, init: RequestInit = {}) => {
    if (!fetch) throw new Error('Listener missing.');

    return fetch(
      new Request(`${app.origin}${path}`, {
        ...init,
        headers: {
          host: new URL(app.origin).host,
          ...Object.fromEntries(new Headers(init.headers)),
        },
      }),
    );
  };

  return { app, request };
};

test('native startup transfers one owned safe profile, serves resources, gates and drains once', async () => {
  const f = await fixture();
  const { app, request } = await startServingAssets(f);
  const config = f.profile().configuration;

  expect(config).toMatchObject({
    jiraEnabled: false,
  });
  expect(await f.profile().auth.metadata()).toMatchObject({
    passwordConfigured: false,
    localTrust: 'enabled',
  });

  const asset = await request('/assets/fixture.js');

  expect(await asset.text()).toBe('fixture');
  expect(asset.headers.get('content-security-policy')).not.toContain(
    "script-src 'self' 'unsafe-inline'",
  );
  expect((await request('/assets/fixture.js', { headers: { host: 'evil.invalid' } })).status).toBe(
    403,
  );
  expect((await request('/assets/%zz')).status).toBe(400);
  expect((await request('/assets/%2e%2e%2f%2e%2e%2fsecret')).status).toBe(404);
  expect(await (await request('/')).text()).toBe('production handler');

  // The API checks its own Host, keys and Origin, so a linked instance's sync reaches it.
  const sync = await request(LINK_SYNC_PATH, { method: 'POST', body: '{}' });

  expect(await sync.text()).toBe('production handler');
  expect((await request('/', { method: 'POST', body: '{}' })).status).toBe(403);

  const claim = await app.claimSession();

  expect(claim.claim.length).toBeGreaterThan(20);
  await expect(app.claimSession()).rejects.toThrow('consumed');
  app.rejectNewRequests();
  expect((await request('/')).status).toBe(503);

  const first = app.close();

  expect(app.close()).toBe(first);
  await first;
  expect(f.calls.slice(-3)).toEqual(['close', 'stop', 'release']);
  await expect(access(`${f.profile().store.path}.lock`)).rejects.toThrow();
});

test('shutdown during listener startup closes the newly owned listener before releasing storage', async () => {
  const f = await fixture();

  f.entry.bindRuntimeListener = async (bind) => {
    const listener = bind();

    await f.entry.closeRuntime();

    return listener;
  };
  await expect(
    startDesktopApplication(f.options, {
      prepareProfile: f.prepareProfile,
      loadServer: async () => f.entry,
      listen: () => ({
        stop: () => {
          f.calls.push('stop');
        },
      }),
    }),
  ).rejects.toThrow('shutting down');
  expect(f.calls.slice(-3)).toEqual(['close', 'stop', 'release']);
});

test('listener collision never adopts a listener or issues a launch claim and closes ownership', async () => {
  const f = await fixture();
  let issues = 0;

  await expect(
    startDesktopApplication(f.options, {
      prepareProfile: async (input) => {
        const profile = await f.prepareProfile(input);

        profile.auth.issuePrivateClaim = async () => {
          issues++;
          throw new Error('must not issue');
        };

        return profile;
      },
      loadServer: async () => f.entry,
      listen: () => {
        throw new Error('EADDRINUSE');
      },
    }),
  ).rejects.toThrow('EADDRINUSE');
  expect(issues).toBe(0);
  expect(f.calls.slice(-2)).toEqual(['close', 'release']);

  const reopened = await openOwnedStore({ database: f.profile().store.path });

  await reopened.close();
});

test('startup exposes failed cleanup as retained ownership rather than a safe-to-quit failure', async () => {
  const f = await fixture();

  f.failClose();
  await expect(
    startDesktopApplication(f.options, {
      prepareProfile: f.prepareProfile,
      loadServer: async () => f.entry,
      listen: () => {
        throw new Error('EADDRINUSE');
      },
    }),
  ).rejects.toThrow('Desktop startup could not close safely.');
  await expect(openOwnedStore({ database: f.profile().store.path })).rejects.toThrow();
});

test('claim issuance failure closes the owned listener; failed drain never reports success', async () => {
  const f = await fixture();

  await expect(
    startDesktopApplication(f.options, {
      prepareProfile: async (input) => {
        const profile = await f.prepareProfile(input);

        profile.auth.issuePrivateClaim = async () => {
          throw new Error('device proof lost');
        };

        return profile;
      },
      loadServer: async () => f.entry,
      listen: () => ({
        stop: async () => {
          f.calls.push('stop');
        },
      }),
    }),
  ).rejects.toThrow('device proof lost');
  expect(f.calls.slice(-3)).toEqual(['close', 'stop', 'release']);
});

test('invalid persisted native binding fails before runtime startup and releases its private profile', async () => {
  const f = await fixture();

  await expect(
    startDesktopApplication(f.options, {
      prepareProfile: async (input) => {
        const profile = await f.prepareProfile(input);

        profile.configuration.host = '0.0.0.0';

        return profile;
      },
      loadServer: async () => f.entry,
      listen: () => {
        throw new Error('must not bind');
      },
    }),
  ).rejects.toThrow('exact private loopback');
  expect(f.calls.toSorted()).toEqual(['hook', 'profile']);

  const reopened = await openOwnedStore({ database: f.profile().store.path });

  await reopened.close();
});

test('failed runtime drainage keeps ownership and returns the same rejected close promise', async () => {
  const f = await fixture();

  const app = await startDesktopApplication(f.options, {
    prepareProfile: f.prepareProfile,
    loadServer: async () => f.entry,
    listen: () => ({ stop: () => {} }),
  });

  f.failClose();

  const closing = app.close();

  expect(app.close()).toBe(closing);
  await expect(closing).rejects.toThrow('fixture drain failed');
  await expect(openOwnedStore({ database: f.profile().store.path })).rejects.toThrow();
  await expect(app.claimSession()).rejects.toThrow('shutting down');
});
