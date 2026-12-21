import { access } from 'node:fs/promises';
// oxlint-disable-next-line no-restricted-syntax -- A child the test starts with a temporary HOME; it only reports it.
import { homedir } from 'node:os';
import { resolve } from 'node:path';

import { applicationFixture } from '../src/desktop/application.fixture';
import type { DesktopApplication, DesktopHost } from '../src/desktop/host';
import type { BackendLaunchOptions } from '../src/server/local-backend/launch';

export const resolveOwnerHome = async () => homedir();

export const resolveOwnerAccount = async () => {
  throw new Error('Fixture must not read the owner account.');
};

export const readBackendEnvironment = async () => {
  throw new Error('Fixture must not read the login shell.');
};

// The launcher catches a store that fails to open, so this says so where the test looks: its stderr.
export const keychain = () => {
  console.error('Fixture must not open the Keychain.');

  return undefined;
};

export const ensureBackend = async () => {
  throw new Error('Fixture must not start a backend.');
};

export const bundledKeeper = async () => ({});

export const spawnDaemon = () => {
  throw new Error('Fixture must not start a backend.');
};

export const startDesktopClient = async (
  options: BackendLaunchOptions,
): Promise<DesktopApplication> => {
  await access(resolve(options.resourcesPath, 'server/server.js'));
  await access(resolve(options.resourcesPath, 'client/assets/fixture.js'));
  console.log(JSON.stringify(options));

  return applicationFixture({
    claimSession: async () => {
      throw new Error('Fixture must not claim a session.');
    },
  });
};

export const createElectrobunHost = (): DesktopHost => ({
  createWindow: () => ({
    setFullScreen: () => {},
    isFullScreen: () => true,
    setInstances: () => {},
  }),
  onBeforeQuit: () => {},
  onQuit: () => {},
  onEscape: () => {},
  onToggleFullScreen: () => {},
  openExternal: () => {
    throw new Error('Fixture must not open a browser.');
  },
  quit: () => {
    throw new Error('Fixture must not quit a native process.');
  },
  reportShutdownFailure: () => {
    throw new Error('Unexpected fixture shutdown failure.');
  },
});

export const reportDesktopStartupFailure = async () => {
  throw new Error('Unexpected fixture startup failure.');
};
