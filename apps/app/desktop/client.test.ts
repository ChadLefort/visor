import { expect, test } from 'bun:test';

import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import type { InstanceList } from '@visor/shared/link/instances';

import { attachDesktopHost } from '../src/desktop/host';
import type { DesktopHost } from '../src/desktop/host';
import { startDesktopClient } from './client';

const options = {
  root: '/fixture/profile',
  resourcesPath: '/fixture/Visor.app',
  daemonPath: '/fixture/daemon.js',
};

const claim = { claim: 'private', expiresAt: Date.now() + 60_000 };

const backend = () => async () => ({
  origin: 'http://127.0.0.1:3141',
  instanceId: 'fixture',
  pid: process.pid,
  claimSession: async () => claim,
  share: async () => ({ state: 'off' as const }),
  unshare: async () => ({ state: 'off' as const }),
  sharingStatus: async () => ({ state: 'off' as const }),
  appearance: async () => DEFAULT_APPEARANCE,
  chooseTheme: async () => DEFAULT_APPEARANCE,
  instances: async () => {
    throw new Error('No instances check here.');
  },
  instanceList: async () => {
    throw new Error('No instance list here.');
  },
  signInInstance: async () => undefined,
  usage: async () => [],
  reportLaunch: async () => {},
  paneHost: async () => undefined,
  paneSeen: async () => {},
  mcpClients: async () => [],
  createMcpClient: async () => {
    throw new Error('No MCP clients here.');
  },
  revokeMcpClient: async () => false,
  newRelease: async () => undefined,
  shutdown: async () => {},
});

test('desktop startup shares the backend on the LAN without waiting on it', async () => {
  let shares = 0;

  await startDesktopClient(options, backend(), async (client) => {
    shares += 1;
    expect(client.origin).toBe('http://127.0.0.1:3141');
  });
  expect(shares).toBe(1);
});

test('a sharing failure leaves the desktop app running locally', async () => {
  const errors: unknown[] = [];
  const logged = Promise.withResolvers<void>();
  const original = console.error;

  console.error = (message: unknown) => {
    errors.push(message);
    logged.resolve();
  };

  try {
    const application = await startDesktopClient(options, backend(), async () => {
      throw new Error('Configure an owner password before enabling LAN sharing.');
    });

    await logged.promise;
    expect(await application.claimSession()).toEqual(claim);
    expect(errors).toEqual([
      'Visor LAN sharing is off. Configure an owner password before enabling LAN sharing.',
    ]);
  } finally {
    console.error = original;
  }
});

test('a linked restart renews desktop claims against the current backend', async () => {
  const freshClaim = { claim: 'new-private', expiresAt: Date.now() + 60_000 };
  let reads = 0;

  const application = await startDesktopClient(
    options,
    async () => ({
      ...(await backend()()),
      claimSession: async () => {
        throw new Error('The backend record changed.');
      },
    }),
    async () => {},
    async () => {
      reads += 1;

      return { ...(await backend()()), claimSession: async () => freshClaim };
    },
  );

  expect(await application.claimSession()).toEqual(freshClaim);
  expect(reads).toBe(1);
  application.rejectNewRequests();
  await expect(application.claimSession()).rejects.toThrow('detached');
  expect(reads).toBe(1);
});

const fixture = async () => {
  let stops = 0;
  let failStop = false;

  const application = await startDesktopClient(
    options,
    async () => ({
      ...(await backend()()),
      shutdown: async () => {
        stops += 1;

        if (failStop) {
          throw new Error('drain failed');
        }
      },
    }),
    async () => {},
  );

  return {
    application,
    stops: () => stops,
    fail: () => {
      failStop = true;
    },
  };
};

test('native detach never stops the backend, while explicit stop uses private RPC', async () => {
  const { application, stops } = await fixture();

  expect(await application.claimSession()).toEqual(claim);
  application.rejectNewRequests();
  await application.close();
  expect(stops()).toBe(0);
  await expect(application.claimSession()).rejects.toThrow('detached');
  await application.stopBackend();
  expect(stops()).toBe(1);
});

test('failed backend drain stays visible, attached, and does not quit', async () => {
  const { application, fail, stops } = await fixture();
  let stop = async () => {};
  let quit = 0;
  let failures = 0;

  const host: DesktopHost = {
    createWindow: () => ({
      setFullScreen: () => {},
      isFullScreen: () => false,
      setInstances: () => {},
    }),
    onBeforeQuit: () => {},
    onQuit: () => {},
    onEscape: () => {},
    onToggleFullScreen: () => {},
    onStopBackend: (callback) => {
      stop = callback;
    },
    openExternal: () => false,
    quit: () => {
      quit += 1;
    },
    reportShutdownFailure: () => {
      failures += 1;
    },
  };

  const pending = Promise.resolve(application);

  const { lifecycle } = attachDesktopHost(
    {
      setup: {
        origin: application.origin,
        saveWindowLook: async () => {},
        saveLaunchColors: async () => {},
        saveEditorPreferences: async () => {},
      },
      application: pending,
    },
    host,
  );

  await pending;
  fail();
  await stop();
  expect(stops()).toBe(1);
  expect(failures).toBe(1);
  expect(quit).toBe(0);
  expect(lifecycle.state).toBe('running');
  expect(await application.claimSession()).toEqual(claim);
});

test('stopping a backend that was already stopped outside the app just finishes', async () => {
  let replacementStops = 0;

  const stale = await startDesktopClient(
    options,
    async () => ({
      ...(await backend()()),
      shutdown: async () => {
        throw new Error('The backend record changed.');
      },
    }),
    async () => {},
    async () => undefined,
  );

  await stale.stopBackend();

  const restarted = await startDesktopClient(
    options,
    async () => ({
      ...(await backend()()),
      shutdown: async () => {
        throw new Error('The backend record changed.');
      },
    }),
    async () => {},
    async () => ({
      ...(await backend()()),
      shutdown: async () => {
        replacementStops += 1;
      },
    }),
  );

  await restarted.stopBackend();
  expect(replacementStops).toBe(1);
});

test("the window's reports and asks reach the backend as they are", async () => {
  const calls: unknown[] = [];
  const timing = { steps: [], launchedAt: 1000 };
  const seen = { nonce: 'a'.repeat(32), view: 3, partition: null };

  const application = await startDesktopClient(
    options,
    async () => ({
      ...(await backend()()),
      reportLaunch: async (launch) => {
        calls.push(launch);
      },
      paneHost: async () => 'https://visor-mac.example',
      paneSeen: async (report) => {
        calls.push(report);
      },
    }),
    async () => {},
  );

  await application.reportLaunch?.(timing);
  await application.paneSeen?.(seen);
  expect(await application.paneHost?.()).toBe('https://visor-mac.example');
  expect(calls).toEqual([timing, seen]);
});

test('the window follows the instance list from whichever backend answers, until it detaches', async () => {
  const tower = { instances: [{ name: 'Tower', url: 'https://tower.example.com' }] };
  const joined = { instances: [...tower.instances, { name: 'M1', url: 'https://m1.example.com' }] };
  const asked: (string | undefined)[] = [];
  const held = Promise.withResolvers<{ list: InstanceList; tag: string }>();
  const waiting = Promise.withResolvers<void>();
  const retry = Promise.withResolvers<void>();
  const following = Promise.withResolvers<void>();
  let found = 0;

  const first = {
    ...(await backend()()),
    instanceList: async (tag?: string) => {
      asked.push(tag);

      if (asked.length === 1) return { list: tower, tag: 'tower' };

      throw new Error('Local backend is no longer available.');
    },
  };

  const restarted = {
    ...(await backend()()),
    instanceList: async (tag?: string) => {
      asked.push(tag);

      if (tag === 'tower') return { list: joined, tag: 'joined' };

      following.resolve();

      return held.promise;
    },
  };

  const application = await startDesktopClient(
    options,
    async () => first,
    async () => {},
    async () => {
      found += 1;

      return restarted;
    },
    () => {
      waiting.resolve();

      return retry.promise;
    },
  );

  const heard: InstanceList[] = [];

  application.followInstances?.((list) => heard.push(list));
  await waiting.promise;
  expect([heard, asked, found]).toEqual([[tower], [undefined, 'tower'], 0]);

  retry.resolve();
  await following.promise;
  expect([heard, asked, found]).toEqual([
    [tower, joined],
    [undefined, 'tower', 'tower', 'joined'],
    1,
  ]);

  await application.close();
  held.resolve({ list: tower, tag: 'tower' });
  // oxlint-disable-next-line visor/test-sleeps -- proves a closed client hears nothing more, and no event marks an absence
  await Bun.sleep(0);
  expect(heard).toEqual([tower, joined]);
  expect(asked).toHaveLength(4);
});
