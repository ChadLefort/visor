import { expect, test } from 'bun:test';

import type { DesktopApplication, DesktopHost } from '../src/desktop/host';
import { startDesktop, type StartupFailure } from './startup';

const fixtureApplication = (calls: string[]): DesktopApplication => ({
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

    return { setFullScreen: () => {}, isFullScreen: () => true };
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
) => ({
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

test('startup attaches the injected native host only after the owned application is ready', async () => {
  const f = fixture();

  expect(await startDesktop(f.dependencies)).toBe(true);
  expect(f.calls).toEqual(['start', 'window', 'ready']);
  expect(f.reports).toEqual([]);
});

test('startup reports a static native error without leaking details or opening a window', async () => {
  const f = fixture();

  f.dependencies.startApplication = async () => {
    throw new Error('EADDRINUSE: fixture-secret-must-not-leak');
  };

  expect(await startDesktop(f.dependencies)).toBe(false);
  expect(f.calls).toEqual([]);
  expect(f.reports).toHaveLength(1);
  expect(JSON.stringify(f.reports)).not.toContain('fixture-secret');
});

test('window creation failure gates and drains the owned application before offering Quit', async () => {
  const f = fixture();

  f.host.createWindow = () => {
    throw new Error('fixture window failure');
  };

  expect(await startDesktop(f.dependencies)).toBe(false);
  expect(f.calls).toEqual(['start', 'gate', 'close']);
  expect(f.reports).toHaveLength(1);
});
