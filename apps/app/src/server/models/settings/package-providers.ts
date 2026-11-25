import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Provider } from '@earendil-works/pi-ai';
import { createClaudeCodeProvider } from '@earendil-works/pi-claude-code/src/provider.ts';
import {
  DefaultPackageManager,
  discoverAndLoadExtensions,
  getAgentDir,
  SettingsManager,
} from '@earendil-works/pi-coding-agent';
import { getLogger } from '@logtape/logtape';
import { antigravityProvider, signOutAntigravity } from '@visor/antigravity/provider';
import { isRecord } from '@visor/shared/json-shape';

import { readSettingsJson } from './global-settings-file';

const logger = getLogger(['visor', 'models', 'package-providers']);

/**
 * Providers Visor ships, so a Claude subscription needs only Claude Code signed in, and Antigravity
 * only a Google account, not Pi or a package of its own. A Pi package that adds one of these is
 * left out.
 */
export const BUNDLED_PROVIDERS: readonly Provider[] = [
  // The package still calls itself experimental.
  { ...createClaudeCodeProvider(), name: 'Claude Code' },
  antigravityProvider,
];

/** Bundled providers whose own tools run where the provider does, outside any sandbox. */
export const OWN_TOOL_PROVIDERS: ReadonlySet<string> = new Set([antigravityProvider.id]);

/** What signing out of a bundled provider takes beyond the login Pi saved, by provider id. */
export const BUNDLED_SIGN_OUTS: Readonly<Record<string, () => Promise<void>>> = {
  [antigravityProvider.id]: signOutAntigravity,
};

const bundled = new Set(BUNDLED_PROVIDERS.map((provider) => provider.id));

const isBundledProvider = (id: string) => bundled.has(id);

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

    return runtime.pendingNativeProviderRegistrations
      .map(({ provider }) => provider)
      .filter((provider) => !isBundledProvider(provider.id));
  } finally {
    await rm(empty, { recursive: true, force: true });
  }
};

/**
 * Pi's packages as its settings list them, to tell when `pi install` has changed them, or undefined
 * while the settings can't be read. Pi installs a package before it lists it, so a listed one loads.
 */
export const piPackages = (agentDir = getAgentDir()) => {
  try {
    return JSON.stringify(configuredPackages(agentDir));
  } catch {
    // Pi may be partway through writing them; the next look reads them whole.
    return undefined;
  }
};

// The model runtime and the settings catalog both ask, so each Pi setup loads once until its
// packages change. A load that failed or ran out of time isn't kept, so the next ask tries again.
const loaded = new Map<string, { packages?: string; providers: Promise<Provider[]> }>();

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
 * Providers that the owner's Pi packages add, other than the ones Visor ships. Only extensions
 * whose source registers a provider are loaded. None at all when Pi's packages can't be read.
 */
export const loadPackageProviders = (agentDir = getAgentDir()) => {
  const packages = piPackages(agentDir);
  const kept = loaded.get(agentDir);

  if (kept && kept.packages === packages) return kept.providers;

  const providers = loadInTime(agentDir);

  loaded.set(agentDir, { packages, providers });

  return providers;
};

/** Every provider Visor offers: the ones it ships, then the ones the owner's Pi packages add. */
export const loadProviders = async (agentDir = getAgentDir()) => [
  ...BUNDLED_PROVIDERS,
  ...(await loadPackageProviders(agentDir)),
];
