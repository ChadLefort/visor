import { getLogger } from '@logtape/logtape';
import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';
import * as z from 'zod/mini';

import {
  markStartup,
  noteStartupBuild,
  readyFlagWithTiming,
  takeReadyFlag,
} from '~/server/runtime/startup-timing';

import type { DesktopServerEntry } from './application';
import { defaultBackendResources, parseDaemonArguments } from './arguments';
import { enterOwnerEnvironment } from './owner-environment';

const ENVIRONMENT_READY = DESKTOP_RUNTIME.ownerEnvironmentReady;
const environmentReady = import.meta.main && takeReadyFlag(ENVIRONMENT_READY, process.argv[2]);

if (environmentReady) process.argv.splice(2, 1);

const logger = getLogger(['visor', 'backend']);

const exported = <K extends keyof DesktopServerEntry>() =>
  z.custom<DesktopServerEntry[K]>((value) => typeof value === 'function');

const DesktopServerEntrySchema = z.looseObject({
  rejectUntrustedRequest: exported<'rejectUntrustedRequest'>(),
  securityHeaders: exported<'securityHeaders'>(),
  clientAssetResponse: exported<'clientAssetResponse'>(),
  framePageResponse: exported<'framePageResponse'>(),
  isApiPath: exported<'isApiPath'>(),
  default: z.custom<DesktopServerEntry['default']>(
    (value) =>
      typeof value === 'object' &&
      value !== null &&
      'fetch' in value &&
      typeof value.fetch === 'function',
  ),
  startRuntime: exported<'startRuntime'>(),
  getRuntimeConfig: exported<'getRuntimeConfig'>(),
  bindRuntimeListener: exported<'bindRuntimeListener'>(),
  onRuntimeClose: exported<'onRuntimeClose'>(),
  closeRuntime: exported<'closeRuntime'>(),
  enableRuntimeRestart: exported<'enableRuntimeRestart'>(),
  runtimeEnded: exported<'runtimeEnded'>(),
});

type DaemonOptions = Exclude<ReturnType<typeof parseDaemonArguments>, { help: true }>;

// Loaded only once the environment is the owner's: the first process just reads it and replaces
// itself, so loading the backend there would only load it twice.
const loadDaemonModules = async () => {
  const [
    { sharedProfilePaths },
    { prepareSharedProfile },
    { startDesktopApplication },
    { keepBackendLogRotated },
    { builtFrom },
    { backUpAtStart },
    { isSharedProfile },
    { homeDirectory },
    { hostPlatform },
  ] = await Promise.all([
    import('~/server/database/profile-paths'),
    import('../auth/profiles/shared-profile'),
    import('./application'),
    import('./log-file'),
    import('~/server/runtime/build-version'),
    import('~/server/backups/startup'),
    import('~/server/backups/place'),
    import('~/server/runtime/home'),
    import('@visor/shared/profile/profile-files.node'),
  ]);

  markStartup('daemon code');

  return {
    sharedProfilePaths,
    prepareSharedProfile,
    startDesktopApplication,
    keepBackendLogRotated,
    builtFrom,
    backUpAtStart,
    isSharedProfile,
    homeDirectory,
    hostPlatform,
  };
};

const startLoadedDaemon = async (
  options: DaemonOptions,
  loaded: (entry: DesktopServerEntry) => void,
) => {
  const {
    sharedProfilePaths,
    prepareSharedProfile,
    startDesktopApplication,
    keepBackendLogRotated,
    builtFrom,
    backUpAtStart,
    isSharedProfile,
    homeDirectory,
    hostPlatform,
  } = await loadDaemonModules();

  const home = homeDirectory();
  const profilePath = options.root ?? sharedProfilePaths(home).root;
  const resourcesPath = options.resourcesPath ?? defaultBackendResources();
  const build = await builtFrom(resourcesPath);

  // Backups and restores happen here, before anything has the profile open.
  if (isSharedProfile(profilePath, home)) {
    await backUpAtStart({ home, platform: hostPlatform(), now: () => new Date(), build });
  }

  keepBackendLogRotated(profilePath);
  noteStartupBuild(build);

  const application = await startDesktopApplication(
    { resourcesPath, profilePath },
    {
      prepareProfile: ({ profilePath, onCompromised }) =>
        prepareSharedProfile({ root: profilePath, port: options.port, onCompromised }),
      loadServer: async (path) => {
        const entry: DesktopServerEntry = DesktopServerEntrySchema.parse(await import(path));

        entry.enableRuntimeRestart();
        loaded(entry);

        return entry;
      },
      listen: (listenOptions) => Bun.serve(listenOptions),
    },
  );

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      void application.close().catch(() => {
        logger.error('Visor backend could not drain; ownership retained.');
        process.exitCode = 1;
      });
    });
  }
};

const runBackendDaemon = async (args: string[], loaded: (entry: DesktopServerEntry) => void) => {
  if (args.length === 1 && args[0] === '--help') {
    console.log(
      'Usage: shared-backend [--root ABSOLUTE_PATH] [--resources ABSOLUTE_PATH] [--port PORT]\nDefaults: ~/.config/visor, application resources and port 3141 for a new profile. No execution permissions are granted by these options.',
    );

    return;
  }

  const options = parseDaemonArguments(args);

  if (options.help) {
    return;
  }

  if (!process.execArgv.includes('--no-env-file')) {
    throw new Error('Backend requires --no-env-file.');
  }

  if (import.meta.main && !environmentReady) {
    return enterOwnerEnvironment((shellMs) => [
      ...process.execArgv,
      import.meta.path,
      readyFlagWithTiming(ENVIRONMENT_READY, shellMs),
      ...args,
    ]);
  }

  await startLoadedDaemon(options, loaded);
};

export const startBackendDaemon = async (args: string[]) => {
  let entry: DesktopServerEntry | undefined;

  try {
    await runBackendDaemon(args, (loaded) => {
      entry = loaded;
    });
  } catch (error) {
    const { configureLogging } = await import('../logging/logging');

    await configureLogging();
    logger.fatal(
      'Visor backend could not start or close safely. Check owner login shell configuration, the private profile and port configuration. {reason}',
      { reason: error instanceof Error ? error.message : '' },
    );
    process.exitCode = 1;
  }

  // Once the runtime has ended, open connector sockets would otherwise keep this alive.
  void entry?.runtimeEnded().then(() => process.exit());
};

if (import.meta.main) {
  process.umask(0o077);
  await startBackendDaemon(process.argv.slice(2));
}
