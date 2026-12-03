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
import type { PackageSource } from '@earendil-works/pi-coding-agent';
import { getLogger } from '@logtape/logtape';
import { antigravityProvider } from '@visor/antigravity/provider';
import { keepValid, reportOnce } from '@visor/shared/wire';
import * as z from 'zod/mini';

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

const bundled = new Set(BUNDLED_PROVIDERS.map((provider) => provider.id));

const isBundledProvider = (id: string) => bundled.has(id);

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
    return JSON.stringify(listedPackages(agentDir));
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

export const loadPackageProviders = (agentDir = getAgentDir()) => {
  const packages = piPackages(agentDir);
  const kept = loaded.get(agentDir);

  if (kept && kept.packages === packages) return kept.providers;

  const providers = loadInTime(agentDir);

  loaded.set(agentDir, { packages, providers });

  return providers;
};

export const loadProviders = async (agentDir = getAgentDir()) => [
  ...BUNDLED_PROVIDERS,
  ...(await loadPackageProviders(agentDir)),
];
