import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Provider } from '@earendil-works/pi-ai';
import type { PackageSource } from '@earendil-works/pi-coding-agent';
import { getLogger } from '@logtape/logtape';
import { antigravityProvider } from '@visor/antigravity/provider';
import { keepValid, reportOnce } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { within } from '~/server/cache/promises';
import { piAgentDir } from '~/server/runtime/home';

import { readSettingsJson } from './global-settings-file';

const logger = getLogger(['visor', 'models', 'package-providers']);

let cachedBundled: Promise<readonly Provider[]> | undefined;

/**
 * Providers Visor ships, so a Claude subscription needs only Claude Code signed in, and Antigravity
 * only a Google account, not Pi or a package of its own. A Pi package that adds one of these is
 * left out.
 */
export const bundledProviders = (): Promise<readonly Provider[]> => {
  cachedBundled ??= import('@earendil-works/pi-claude-code/src/provider.ts')
    .then(({ createClaudeCodeProvider }): readonly Provider[] => [
      // The package still calls itself experimental.
      { ...createClaudeCodeProvider(), name: 'Claude Code' },
      antigravityProvider,
    ])
    .catch((error: unknown) => {
      cachedBundled = undefined;
      throw error;
    });

  return cachedBundled;
};

// A provider that hangs while loading shouldn't hold the backend's start.
const LOAD_TIMEOUT_MS = 5000;

const registersProvider = async (path: string) =>
  (
    await Bun.file(path)
      .text()
      .catch(() => '')
  ).includes('registerProvider');

const providerPaths = async (extensions: { path: string; enabled: boolean }[]) =>
  (
    await Promise.all(
      extensions
        .filter((extension) => extension.enabled)
        .map(async ({ path }) => ((await registersProvider(path)) ? path : undefined)),
    )
  ).filter((path): path is string => Boolean(path));

const resources = z.optional(z.array(z.string()));

const PackageSourceSchema = z.union([
  z.string(),
  z.looseObject({
    source: z.string(),
    autoload: z.optional(z.boolean()),
    extensions: resources,
    skills: resources,
    prompts: resources,
    themes: resources,
  }),
]);

const PackagesSchema = z.catch(z.object({ packages: z.array(z.unknown()) }), () => ({
  packages: [],
}));

const listedPackages = (agentDir: string) =>
  z.parse(PackagesSchema, readSettingsJson(join(agentDir, 'settings.json'))).packages;

const reportSkipped = reportOnce();

const configuredPackages = (agentDir: string): PackageSource[] =>
  keepValid(listedPackages(agentDir), PackageSourceSchema, ({ index, problem }) => {
    reportSkipped([index, problem], () => {
      logger.warn('Pi package {index} in settings.json was skipped: {problem}', { index, problem });
    });
  });

const load = async (agentDir: string) => {
  const configured = configuredPackages(agentDir);

  if (!configured.length) return [];

  const { DefaultPackageManager, discoverAndLoadExtensions, SettingsManager } =
    await import('@earendil-works/pi-coding-agent');

  // Pi's settings are only read here, never locked or written, so they're handed over in memory.
  const packages = new DefaultPackageManager({
    cwd: agentDir,
    agentDir,
    settingsManager: SettingsManager.inMemory({ packages: configured }),
  });

  // A package Pi hasn't installed yet is left for Pi to install.
  const paths = await providerPaths((await packages.resolve(async () => 'skip')).extensions);

  if (!paths.length) return [];

  // oxlint-disable-next-line visor/comments
  // Pi's loader also picks up extension directories under its working and agent directories, so both are
  // an empty directory: only the provider extensions load, never the rest of the owner's Pi setup.
  const empty = await mkdtemp(join(tmpdir(), 'visor-providers-'));

  try {
    const [{ runtime }, bundled] = await Promise.all([
      discoverAndLoadExtensions(paths, empty, empty),
      bundledProviders(),
    ]);

    const bundledIds = new Set(bundled.map((provider) => provider.id));

    return runtime.pendingNativeProviderRegistrations
      .map(({ provider }) => provider)
      .filter((provider) => !bundledIds.has(provider.id));
  } finally {
    await rm(empty, { recursive: true, force: true });
  }
};

/**
 * Pi's packages as its settings list them, to tell when `pi install` has changed them, or undefined
 * while the settings can't be read. Pi installs a package before it lists it, so a listed one loads.
 */
export const piPackages = (agentDir = piAgentDir()) => {
  try {
    return JSON.stringify(listedPackages(agentDir));
  } catch {
    // Pi may be partway through writing them; the next look reads them whole.
    return undefined;
  }
};

// The model runtime and the settings catalog both ask, so each Pi setup loads once until its
// packages change. A load that failed or ran out of time isn't kept, so the next ask tries again.
const loaded = new Map<string, { packages?: string; providers: Promise<Provider[]> }>();

const LATE = Symbol('late');

const loadInTime = async (agentDir: string) => {
  const providers = await within<Provider[] | undefined | typeof LATE>(
    load(agentDir).catch((error: unknown) => {
      logger.warn("Pi package providers couldn't load: {error}", { error });

      return undefined;
    }),
    LOAD_TIMEOUT_MS,
    LATE,
  );

  if (providers === LATE) {
    logger.warn('Pi package providers are still loading, so none are offered yet.');
  }

  if (!Array.isArray(providers)) {
    loaded.delete(agentDir);

    return [];
  }

  return providers;
};

const loadPackageProviders = (agentDir: string) => {
  const packages = piPackages(agentDir);
  const kept = loaded.get(agentDir);

  if (kept && kept.packages === packages) return kept.providers;

  const providers = loadInTime(agentDir);

  loaded.set(agentDir, { packages, providers });

  return providers;
};

export const loadProviders = async (agentDir = piAgentDir()) => {
  const [bundled, packaged] = await Promise.all([
    bundledProviders(),
    loadPackageProviders(agentDir),
  ]);

  return [...bundled, ...packaged];
};
