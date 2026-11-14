import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Provider } from '@earendil-works/pi-ai';
import {
  DefaultPackageManager,
  discoverAndLoadExtensions,
  getAgentDir,
  SettingsManager,
} from '@earendil-works/pi-coding-agent';
import { getLogger } from '@logtape/logtape';
import { isRecord } from '@visor/shared/json-shape';

import { readSettingsJson } from './global-settings-file';

const logger = getLogger(['visor', 'models', 'package-providers']);

// A provider that hangs while loading shouldn't hold the backend's start.
const LOAD_TIMEOUT_MS = 5000;

const registersProvider = async (path: string) =>
  (
    await Bun.file(path)
      .text()
      .catch(() => /* Unreadable extensions cannot be identified as provider registrations. */ '')
  ).includes('registerProvider');

const providerPaths = async (extensions: { path: string; enabled: boolean }[]) =>
  (
    await Promise.all(
      extensions
        .filter((extension) => extension.enabled)
        .map(async ({ path }) => ((await registersProvider(path)) ? path : undefined)),
    )
  ).filter((path): path is string => Boolean(path));

const configuredPackages = (agentDir: string) => {
  const settings = readSettingsJson(join(agentDir, 'settings.json'));
  const packages = isRecord(settings) ? settings.packages : undefined;

  return Array.isArray(packages) ? packages : [];
};

const load = async (agentDir: string) => {
  const configured = configuredPackages(agentDir);

  if (!configured.length) return [];

  // Pi's settings are only read here, never locked or written, so they're handed over in memory.
  const packages = new DefaultPackageManager({
    cwd: agentDir,
    agentDir,
    settingsManager: SettingsManager.inMemory({ packages: configured }),
  });

  // A package Pi hasn't installed yet is left for Pi to install.
  const paths = await providerPaths((await packages.resolve(async () => 'skip')).extensions);

  if (!paths.length) return [];

  // Pi's loader also picks up extension folders under its working and agent folders, so both are
  // an empty folder: only the provider extensions load, never the rest of the owner's Pi setup.
  const empty = await mkdtemp(join(tmpdir(), 'visor-providers-'));

  try {
    const { runtime } = await discoverAndLoadExtensions(paths, empty, empty);

    return runtime.pendingNativeProviderRegistrations.map(({ provider }) => provider);
  } finally {
    await rm(empty, { recursive: true, force: true });
  }
};

// The model runtime and the settings catalog both ask, so each Pi setup loads once. A load that
// failed or ran out of time isn't kept, so the next ask tries again.
const loaded = new Map<string, Promise<Provider[]>>();

const loadInTime = async (agentDir: string) => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<undefined>((done) => {
    timer = setTimeout(() => {
      logger.warn('Pi package providers are still loading, so none are offered yet.');
      done(undefined);
    }, LOAD_TIMEOUT_MS);
  });

  try {
    const providers = await Promise.race([
      load(agentDir).catch((error: unknown) => {
        // A failed load isn't kept, so the next request tries again.
        logger.warn("Pi package providers couldn't load: {error}", { error });

        return undefined;
      }),
      timeout,
    ]);

    if (!providers) loaded.delete(agentDir);

    return providers ?? [];
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Providers that the owner's Pi packages add, like the Claude Code subscription. Only extensions
 * whose source registers a provider are loaded. None at all when Pi's packages can't be read.
 */
export const loadPackageProviders = (agentDir = getAgentDir()) => {
  const providers = loaded.get(agentDir) ?? loadInTime(agentDir);

  loaded.set(agentDir, providers);

  return providers;
};
