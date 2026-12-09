import { expect, test } from 'bun:test';

import { applicationFixture } from '../src/desktop/application.fixture';
import type { DesktopApplication, DesktopHost } from '../src/desktop/host';
import { BackendStartupRefusalError } from '../src/server/local-backend/startup-error';
import { startDesktop } from './startup';
import type { StartupFailure } from './startup';

const fixtureApplication = (calls: string[]) =>
  applicationFixture({
    origin: 'http://127.0.0.1:4310',
    claimSession: async () => ({ claim: 'fixture-private-claim' }),
    rejectNewRequests: () => {
      calls.push('gate');
    },
    close: async () => {
      calls.push('close');
    },
  });

const fixtureHost = (calls: string[]): DesktopHost => ({
  createWindow: () => {
    calls.push('window');

    return { setFullScreen: () => {}, isFullScreen: () => true, setInstances: () => {} };
  },
  onBeforeQuit: () => {},
  onQuit: () => {},
  onEscape: () => {},
  onToggleFullScreen: () => {},
  openExternal: () => false,
  quit: () => {
    calls.push('quit');
  },
  reportShutdownFailure: () => {
    calls.push('shutdown-failure');
  },
});

const fixtureDependencies = (
  calls: string[],
  reports: StartupFailure[],
  application: DesktopApplication,
  host: DesktopHost,
): Parameters<typeof startDesktop>[0] => ({
  prepareWindow: async () => {
    calls.push('setup');

    return {
      origin: application.origin,
      saveWindowLook: async () => {},
      saveLaunchColors: async () => {},
      saveEditorPreferences: async () => {},
    };
  },
  startApplication: async () => {
    calls.push('start');

    return application;
  },
  loadNative: async () => ({
    createElectrobunHost: () => host,
    reportDesktopStartupFailure: async (failure: StartupFailure) => {
      reports.push(failure);
    },
  }),
  onStarted: () => {
    calls.push('ready');
  },
});

const fixture = () => {
  const calls: string[] = [];

  const reports: StartupFailure[] = [];

  const application = fixtureApplication(calls);

  const host = fixtureHost(calls);

  const dependencies = fixtureDependencies(calls, reports, application, host);

  return { calls, reports, application, host, dependencies };
};

test('startup starts the application before it builds the window', async () => {
  const f = fixture();

  expect(await startDesktop(f.dependencies)).toBe(true);
  expect(f.calls).toEqual(['setup', 'start', 'window', 'ready']);
  expect(f.reports).toEqual([]);
});

test("the window waits for the backend's spawn, not for the backend to answer", async () => {
  const f = fixture();
  const { promise: windowBuilt, resolve: built } = Promise.withResolvers<void>();
  const createWindow = f.host.createWindow;

  f.host.createWindow = (options) => {
    built();

    return createWindow(options);
  };

  f.dependencies.startApplication = async (_setup, launching) => {
    f.calls.push('start');
    // oxlint-disable-next-line visor/test-sleeps -- gives a window that ignores the spawn its turn to open first, which no event marks
    await Bun.sleep(0);
    f.calls.push('spawned');
    launching();
    await windowBuilt;
    f.calls.push('answered');

    return f.application;
  };

  expect(await startDesktop(f.dependencies)).toBe(true);
  expect(f.calls).toEqual(['setup', 'start', 'spawned', 'window', 'answered', 'ready']);
});

test('the window opens anyway when the backend never says it has spawned', async () => {
  const f = fixture();

  f.dependencies.windowHoldMs = 0;

  const { promise: windowBuilt, resolve: built } = Promise.withResolvers<void>();
  const createWindow = f.host.createWindow;

  f.host.createWindow = (options) => {
    built();

    return createWindow(options);
  };

  f.dependencies.startApplication = async () => {
    f.calls.push('start');
    await windowBuilt;

    return f.application;
  };

  expect(await startDesktop(f.dependencies)).toBe(true);
  expect(f.calls).toEqual(['setup', 'start', 'window', 'ready']);
});

test('a native host that failed to load is loaded again to report a failed start', async () => {
  const f = fixture();
  const loadNative = f.dependencies.loadNative;
  let loads = 0;

  f.dependencies.loadNative = async () => {
    loads += 1;

    if (loads === 1) throw new Error('fixture native failure');

    return loadNative();
  };

  expect(await startDesktop(f.dependencies)).toBe(false);
  expect(f.calls).toEqual(['setup', 'start', 'gate', 'close']);
  expect(f.reports).toHaveLength(1);
  expect(loads).toBe(2);
});

test('startup reports a static native error without leaking details', async () => {
  const f = fixture();

  f.dependencies.startApplication = async () => {
    throw new Error('EADDRINUSE: fixture-secret-must-not-leak');
  };

  expect(await startDesktop(f.dependencies)).toBe(false);
  expect(f.calls).toEqual(['setup', 'window']);
  expect(f.reports).toHaveLength(1);
  expect(JSON.stringify(f.reports)).not.toContain('fixture-secret');
});

test('startup shows the exact refusal message once for newer storage', async () => {
  const f = fixture();
  let starts = 0;

  f.dependencies.startApplication = async () => {
    starts += 1;

    throw new BackendStartupRefusalError({
      code: 'newer-storage',
      message: 'This data was upgraded by a newer Visor.',
      detail: 'Install that version, or restore the backup from Nov 20, 2026.',
      at: Date.now(),
    });
  };

  expect(await startDesktop(f.dependencies)).toBe(false);
  expect(starts).toBe(1);
  expect(f.reports).toEqual([
    {
      message: 'This data was upgraded by a newer Visor.',
      detail: 'Install that version, or restore the backup from Nov 20, 2026.',
    },
  ]);
});

test('window creation failure reports the failed start and lets go of the application', async () => {
  const f = fixture();

  f.host.createWindow = () => {
    throw new Error('fixture window failure');
  };

  expect(await startDesktop(f.dependencies)).toBe(false);
  expect(f.calls).toEqual(['setup', 'start', 'gate', 'close']);
  expect(f.reports).toHaveLength(1);
});

test('startup says when the window setup and native code are ready, before the window', async () => {
  const f = fixture();

  expect(
    await startDesktop({
      ...f.dependencies,
      onWindowSetup: () => f.calls.push('setup read'),
      onNativeLoaded: () => f.calls.push('native loaded'),
      onWindow: () => f.calls.push('window shown'),
    }),
  ).toBe(true);
  expect(f.calls.indexOf('setup read')).toBeLessThan(f.calls.indexOf('window'));
  expect(f.calls.indexOf('native loaded')).toBeLessThan(f.calls.indexOf('window'));
  expect(f.calls.indexOf('window')).toBeLessThan(f.calls.indexOf('window shown'));
});
