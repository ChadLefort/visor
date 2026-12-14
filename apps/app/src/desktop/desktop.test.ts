import { describe, expect, test } from 'bun:test';

import { applicationFixture } from './application.fixture';
import { attachDesktopHost } from './host';
import type { DesktopApplication, DesktopHost } from './host';
import { createDesktopLifecycle } from './lifecycle';
import {
  classifyNavigation,
  launchNavigationRules,
  nativeNavigationRules,
  ownedOrigin,
} from './navigation';
import { createTrustedClaim } from './protocol';

const deferred = () => {
  let resolve = () => {};

  const promise = new Promise<void>((done) => {
    resolve = done;
  });

  return { promise, resolve };
};

describe('desktop navigation', () => {
  const origin = 'http://127.0.0.1:54231';

  test('uses only an explicit private loopback origin', () => {
    expect(ownedOrigin(`${origin}/`)).toBe(origin);

    for (const value of [
      'http://localhost:54231/',
      'http://127.0.0.1/',
      `${origin}/path`,
      `${origin}/?secret=x`,
      'https://example.com/',
    ]) {
      expect(() => ownedOrigin(value)).toThrow();
    }

    expect(JSON.parse(nativeNavigationRules(origin))).toEqual(['^*', `${origin}/*`]);
    expect(
      JSON.parse(nativeNavigationRules(origin, [origin, 'https://visor-tower.example.com'])),
    ).toEqual(['^*', `${origin}/*`, 'https://visor-tower.example.com/*']);
    expect(JSON.parse(launchNavigationRules(origin))).toEqual(['^*', `${origin}/*`, 'about:blank']);
  });
  test('distinguishes exact-origin navigation and vetted web links', () => {
    expect(classifyNavigation(`${origin}/tickets?q=one`, origin)).toBe('owned');

    for (const url of [
      'https://example.com/path',
      'http://127.0.0.1:54232/',
      'https://127.0.0.1:54231/',
      'http://127.0.0.1.evil.test:54231/',
    ]) {
      expect(classifyNavigation(url, origin)).toBe('external');
    }

    for (const url of [
      'file:///tmp/secret',
      'javascript:alert(1)',
      'durable://claim',
      'https://user:secret@example.com/',
      '//example.com',
      String.raw`https://example.com\evil`,
      'https://example.com/\n',
      undefined,
      {},
    ]) {
      expect(classifyNavigation(url, origin)).toBe('reject');
    }
  });
});

const drainingLifecycle = (calls: string[], closing: ReturnType<typeof deferred>) =>
  createDesktopLifecycle(
    {
      rejectNewRequests: () => {
        calls.push('reject');
      },
      close: async () => {
        calls.push('close');
        await closing.promise;
        calls.push('release');
      },
    },
    () => {
      calls.push('quit');
    },
  );

const failingLifecycle = (calls: string[], failure: string) => {
  const operation = (name: string) => {
    calls.push(name);

    if (name === failure) {
      throw new Error(name);
    }
  };

  return createDesktopLifecycle(
    {
      rejectNewRequests: () => operation('reject'),
      close: async () => {
        operation('close');
        operation('release');
      },
    },
    () => operation('quit'),
  );
};

describe('desktop lifecycle', () => {
  test('vetoes shutdown synchronously, drains once, releases lock, then quits', async () => {
    const calls: string[] = [];
    const closing = deferred();
    const lifetime = drainingLifecycle(calls, closing);
    const first = lifetime.shutdown();

    expect(lifetime.shutdown()).toBe(first);
    expect(calls).toEqual(['reject']);
    expect(() => lifetime.assertRunning()).toThrow();
    await Promise.resolve();
    expect(calls).toEqual(['reject', 'close']);
    closing.resolve();
    await first;
    expect(calls).toEqual(['reject', 'close', 'release', 'quit']);
    expect(lifetime.state).toBe('closed');
  });
  test('reentrant quit while closing the request gate shares cleanup', async () => {
    let reentry: Promise<void> | undefined;
    let closes = 0;

    const lifecycle = createDesktopLifecycle(
      {
        rejectNewRequests: () => {
          reentry = lifecycle.shutdown();
        },
        close: async () => {
          closes += 1;
        },
      },
      () => {},
    );

    const pending = lifecycle.shutdown();

    expect(reentry).toBe(pending);
    await pending;
    expect(closes).toBe(1);
  });
  test.each(['reject', 'close', 'release'])('fails closed when %s fails', async (failure) => {
    const calls: string[] = [];
    const lifetime = failingLifecycle(calls, failure);

    await expect(lifetime.shutdown()).rejects.toThrow(failure);
    expect(lifetime.state).toBe('failed');
    expect(calls).not.toContain('quit');

    if (failure !== 'release') {
      expect(calls).not.toContain('release');
    }
  });
});

test('trusted claim returns exactly once and issuer failure cannot reissue', async () => {
  const claim = createTrustedClaim(
    async () => ({ claim: 'fixture' }),
    () => {},
  );

  expect(await claim()).toEqual({ claim: 'fixture' });
  await expect(claim()).rejects.toThrow('consumed');

  const failed = createTrustedClaim(
    async () => {
      throw new Error('issuer failed');
    },
    () => {},
  );

  await expect(failed()).rejects.toThrow('issuer failed');
  await expect(failed()).rejects.toThrow('consumed');
});

test('claim is private, consumed before awaiting, and rejected during shutdown', async () => {
  const pending = deferred();
  let running = true;

  const claim = createTrustedClaim(
    async () => {
      await pending.promise;

      return { claim: 'fixture-only' };
    },
    () => {
      if (!running) {
        throw new Error('closing');
      }
    },
  );

  const first = claim();

  await expect(claim()).rejects.toThrow('consumed');
  running = false;
  pending.resolve();
  await expect(first).rejects.toThrow('closing');
});

type FakeHostState = {
  beforeQuit: (event: { response?: { allow: boolean } }) => void;
  escape: () => void;
  toggle: () => void;
  fullscreen: boolean;
};

const fakeHost = (calls: string[], state: FakeHostState): DesktopHost => ({
  createWindow: () => ({
    setFullScreen: (enabled) => {
      state.fullscreen = enabled;
      calls.push(`fullscreen:${enabled}`);
    },
    isFullScreen: () => state.fullscreen,
    setInstances: () => {},
  }),
  onBeforeQuit: (handler) => {
    state.beforeQuit = handler;
  },
  onQuit: () => {},
  onEscape: (handler) => {
    state.escape = handler;
  },
  onToggleFullScreen: (handler) => {
    state.toggle = handler;
  },
  openExternal: () => {
    calls.push('external');

    return true;
  },
  quit: () => {
    const event = {};

    state.beforeQuit(event);
    expect(event).toEqual({});
    calls.push('quit');
  },
  reportShutdownFailure: () => {
    calls.push('failure');
  },
});

const fakeSetup = {
  origin: 'http://127.0.0.1:54231',
  saveWindowLook: async () => {},
  saveLaunchColors: async () => {},
  saveEditorPreferences: async () => {},
};

const fakeApplication = (calls: string[]) =>
  applicationFixture({
    origin: 'http://127.0.0.1:54231',
    rejectNewRequests: () => {
      calls.push('reject');
    },
    close: async () => {
      calls.push('close', 'release');
    },
  });

test('fake host supports native Escape, fullscreen menu and cancelled quit', async () => {
  const calls: string[] = [];

  const state: FakeHostState = {
    beforeQuit: () => {},
    escape: () => {},
    toggle: () => {},
    fullscreen: false,
  };

  const application = Promise.resolve(fakeApplication(calls));
  const desktop = attachDesktopHost({ setup: fakeSetup, application }, fakeHost(calls, state));

  await application;

  expect(state.fullscreen).toBe(false);
  expect(calls).toEqual([]);
  state.escape();
  state.toggle();
  expect(calls).toEqual(['fullscreen:false', 'fullscreen:true']);
  expect(desktop.openExternal('file:///tmp/secret')).toBe(false);
  expect(desktop.openExternal('https://example.com')).toBe(true);

  const event = {};

  state.beforeQuit(event);
  expect(event).toEqual({ response: { allow: false } });
  expect(calls.at(-1)).toBe('reject');
  await desktop.lifecycle.shutdown();
  expect(calls.slice(-4)).toEqual(['reject', 'close', 'release', 'quit']);
  expect(() => desktop.openExternal('https://example.com')).toThrow();
});

test('Restart Backend stops it, then opens Visor again as the window quits; a failed stop does neither', async () => {
  const run = async (failing: boolean) => {
    const calls: string[] = [];
    let stop: (restart?: boolean) => Promise<void> = async () => {};

    const state: FakeHostState = {
      beforeQuit: () => {},
      escape: () => {},
      toggle: () => {},
      fullscreen: false,
    };

    const application = Promise.resolve({
      ...fakeApplication(calls),
      stopBackend: async () => {
        calls.push('stop');

        if (failing) {
          throw new Error('drain failed');
        }
      },
    });

    attachDesktopHost(
      { setup: fakeSetup, application },
      {
        ...fakeHost(calls, state),
        onStopBackend: (callback) => {
          stop = callback;
        },
        relaunch: () => {
          calls.push('relaunch');
        },
      },
    );
    await application;
    await stop(true);

    return calls;
  };

  expect(await run(false)).toEqual(['stop', 'relaunch', 'reject', 'close', 'release', 'quit']);
  expect(await run(true)).toEqual(['stop', 'failure']);
});

test('the window opens on its launch page at once and loads the app only once the backend answers', async () => {
  const calls: string[] = [];
  const opened: Promise<unknown>[] = [];
  let pending: (application: ReturnType<typeof fakeApplication>) => void = () => {};

  const state: FakeHostState = {
    beforeQuit: () => {},
    escape: () => {},
    toggle: () => {},
    fullscreen: false,
  };

  const application = new Promise<ReturnType<typeof fakeApplication>>((resolve) => {
    pending = resolve;
  });

  attachDesktopHost(
    { setup: fakeSetup, application },
    {
      ...fakeHost(calls, state),
      createWindow: (options) => {
        calls.push('window');
        opened.push(options.opened.then(() => calls.push('app page')));
        expect(options.launchPage).toContain("default-src 'none'");
        expect(options.launchPage).not.toContain('<script');
        expect(options.launchShown).toBeDefined();
        expect(Math.abs((options.launchShown ?? 0) - Date.now())).toBeLessThan(1000);

        return { setFullScreen: () => {}, isFullScreen: () => false, setInstances: () => {} };
      },
    },
  );

  await Promise.resolve();
  expect(calls).toEqual(['window']);
  pending(fakeApplication(calls));
  await opened[0];
  expect(calls).toEqual(['window', 'app page']);
});

test('the window skips the separate launch page but still shows the quick intro when the backend is already running', async () => {
  const calls: string[] = [];

  const state: FakeHostState = {
    beforeQuit: () => {},
    escape: () => {},
    toggle: () => {},
    fullscreen: false,
  };

  let captured: Parameters<DesktopHost['createWindow']>[0] | undefined;

  const application = Promise.resolve(fakeApplication(calls));

  attachDesktopHost(
    { setup: { ...fakeSetup, running: true }, application },
    {
      ...fakeHost(calls, state),
      createWindow: (options) => {
        captured = options;

        return { setFullScreen: () => {}, isFullScreen: () => false, setInstances: () => {} };
      },
    },
  );

  await application;
  expect(captured?.launchPage).toBeUndefined();
  expect(captured?.launchShown).toBeDefined();
  expect(Math.abs((captured?.launchShown ?? 0) - Date.now())).toBeLessThan(1000);
});

test('a quit before the backend answers detaches the application once it does', async () => {
  const calls: string[] = [];
  let pending: (application: ReturnType<typeof fakeApplication>) => void = () => {};

  const state: FakeHostState = {
    beforeQuit: () => {},
    escape: () => {},
    toggle: () => {},
    fullscreen: false,
  };

  const application = new Promise<ReturnType<typeof fakeApplication>>((resolve) => {
    pending = resolve;
  });

  const desktop = attachDesktopHost({ setup: fakeSetup, application }, fakeHost(calls, state));

  await desktop.lifecycle.shutdown();
  expect(calls).toEqual(['quit']);
  pending(fakeApplication(calls));
  await application;
  await Promise.resolve();
  expect(calls).toEqual(['quit', 'reject']);
});

test("the window's pane calls wait for the backend", async () => {
  const seen = { nonce: 'a'.repeat(32), view: 3, partition: null };
  const reports: unknown[] = [];
  const windows: Parameters<DesktopHost['createWindow']>[0][] = [];
  let pending: (application: DesktopApplication) => void = () => {};

  const state: FakeHostState = {
    beforeQuit: () => {},
    escape: () => {},
    toggle: () => {},
    fullscreen: false,
  };

  const host: DesktopHost = {
    ...fakeHost([], state),
    createWindow: (options) => {
      windows.push(options);

      return { setFullScreen: () => {}, isFullScreen: () => false, setInstances: () => {} };
    },
  };

  const application = new Promise<DesktopApplication>((resolve) => {
    pending = resolve;
  });

  attachDesktopHost({ setup: fakeSetup, application }, host);

  const address = windows[0]?.paneHost();
  const reported = windows[0]?.paneSeen(seen);

  pending({
    ...fakeApplication([]),
    paneHost: async () => 'https://visor-mac.example',
    paneSeen: async (report) => {
      reports.push(report);
    },
  });

  expect(await address).toBe('https://visor-mac.example');
  await reported;
  expect(reports).toEqual([seen]);
});
