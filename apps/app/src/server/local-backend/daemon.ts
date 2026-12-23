import { join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { compiledBackendArguments } from '@visor/shared/build/bun-executable.node';
import { DESKTOP_RUNTIME, PROFILE_DATABASE } from '@visor/shared/build/desktop-runtime';

import { readyFlagWithTiming } from '~/server/runtime/ready-flag';
import { markStartup, noteStartupBuild, takeReadyFlag } from '~/server/runtime/startup-timing';

import type { DesktopServerEntry } from './application';
import { defaultBackendResources, parseDaemonArguments } from './arguments';
import { enterOwnerEnvironment } from './owner-environment';
import { BackendStartupRefusalError } from './startup-error';

const ENVIRONMENT_READY = DESKTOP_RUNTIME.ownerEnvironmentReady;

const logger = getLogger(['visor', 'backend']);

type DaemonOptions = Exclude<ReturnType<typeof parseDaemonArguments>, { help: true }>;

export type DaemonRuntime = {
  compiled?: boolean;
  loadEmbeddedServer?: () => Promise<unknown>;
};

// Loaded only once the environment is the owner's: the first process just reads it and replaces
// itself, so loading the backend there would only load it twice.
const loadDaemonModules = async () => {
  const [
    { sharedProfilePaths },
    { prepareSharedProfile },
    { DesktopServerEntrySchema, startDesktopApplication },
    { keepBackendLogRotated },
    { backUpAtStart, ensureUpgradeBackupTracked, newestCompatibleUpgradeBackup },
    { clearPinnedUpgrade },
    { isSharedProfile },
    { inspectStorageFormat, NewerStorageError, newerStorageRefusal },
    { clearStartupError, writeStartupError },
    { homeDirectory },
    { hostPlatform },
  ] = await Promise.all([
    import('~/server/database/profile-paths'),
    import('../auth/profiles/shared-profile'),
    import('./application'),
    import('./log-file'),
    import('~/server/backups/startup'),
    import('~/server/backups/state'),
    import('~/server/backups/place'),
    import('~/server/database/storage-format'),
    import('./startup-error'),
    import('~/server/runtime/home'),
    import('@visor/shared/profile/profile-files.node'),
  ]);

  markStartup('daemon code');

  return {
    sharedProfilePaths,
    prepareSharedProfile,
    DesktopServerEntrySchema,
    startDesktopApplication,
    keepBackendLogRotated,
    backUpAtStart,
    ensureUpgradeBackupTracked,
    newestCompatibleUpgradeBackup,
    clearPinnedUpgrade,
    isSharedProfile,
    inspectStorageFormat,
    NewerStorageError,
    newerStorageRefusal,
    clearStartupError,
    writeStartupError,
    homeDirectory,
    hostPlatform,
  };
};

type DaemonModules = Awaited<ReturnType<typeof loadDaemonModules>>;

const prepareDaemonStorage = async (
  modules: DaemonModules,
  {
    home,
    profilePath,
    build,
    shared,
  }: { home: string; profilePath: string; build: string; shared: boolean },
) => {
  const database = join(profilePath, PROFILE_DATABASE);

  await modules.clearStartupError(profilePath).catch(() => {});

  const startedAt = Date.now();

  // Backups and restores happen here, before anything has the profile open.
  const backedUp = shared
    ? await modules.backUpAtStart({
        home,
        platform: modules.hostPlatform(),
        now: () => new Date(),
        build,
      })
    : undefined;

  const checked = backedUp?.format;

  const refuseNewerStorage = async (): Promise<never> => {
    const backup = shared ? await modules.newestCompatibleUpgradeBackup(home) : undefined;
    const refusal = modules.newerStorageRefusal(backup);

    await modules.writeStartupError(profilePath, refusal).catch(() => {});
    throw new BackendStartupRefusalError({ ...refusal, at: Date.now() });
  };

  const format = checked ?? modules.inspectStorageFormat(database);

  if (format.status === 'unreadable' && !checked) {
    const { configureLogging } = await import('../logging/logging');

    await configureLogging();
    logger.warning('Could not inspect storage format at {database}: {reason}', {
      database,
      reason: format.reason,
    });
  }

  if (format.status === 'newer') await refuseNewerStorage();

  if (shared && format.status === 'upgrade') {
    await modules.ensureUpgradeBackupTracked(home, build, startedAt);
  }

  return { refuseNewerStorage, finishPrune: backedUp?.finishPrune };
};

const startLoadedDaemon = async (
  options: DaemonOptions,
  loaded: (entry: DesktopServerEntry) => void,
  runtime: DaemonRuntime,
) => {
  const resourcesPath = options.resourcesPath ?? defaultBackendResources();

  if (runtime.compiled) process.chdir(resourcesPath);

  const [modules, build] = await Promise.all([
    loadDaemonModules(),
    import('~/server/runtime/build-version').then(({ builtFrom }) => builtFrom(resourcesPath)),
  ]);

  const home = modules.homeDirectory();
  const profilePath = options.root ?? modules.sharedProfilePaths(home).root;
  const shared = modules.isSharedProfile(profilePath, home);

  const { refuseNewerStorage, finishPrune } = await prepareDaemonStorage(modules, {
    home,
    profilePath,
    build,
    shared,
  });

  markStartup('backups');
  modules.keepBackendLogRotated(profilePath);
  noteStartupBuild(build);

  const application = await modules
    .startDesktopApplication(
      { resourcesPath, profilePath },
      {
        prepareProfile: ({ profilePath, onCompromised }) =>
          modules.prepareSharedProfile({
            root: profilePath,
            port: options.port,
            onCompromised,
            allowUpgrade: true,
          }),
        loadServer: async (path) => {
          const entry: DesktopServerEntry = modules.DesktopServerEntrySchema.parse(
            runtime.loadEmbeddedServer ? await runtime.loadEmbeddedServer() : await import(path),
          );

          entry.enableRuntimeRestart();
          loaded(entry);

          return entry;
        },
        listen: (listenOptions) => Bun.serve(listenOptions),
      },
    )
    .catch(async (error: unknown) => {
      if (error instanceof modules.NewerStorageError) return refuseNewerStorage();

      throw error;
    });

  if (shared) await modules.clearPinnedUpgrade(home).catch(() => {});

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      void application.close().catch(() => {
        logger.error('Visor backend could not drain; ownership retained.');
        process.exitCode = 1;
      });
    });
  }

  return finishPrune;
};

const runBackendDaemon = async (
  args: string[],
  loaded: (entry: DesktopServerEntry) => void,
  runtime: DaemonRuntime,
) => {
  const environmentReady = takeReadyFlag(ENVIRONMENT_READY, args[0]);

  if (environmentReady && process.argv[2] === args[0]) process.argv.splice(2, 1);

  const forwarded = environmentReady ? args.slice(1) : args;
  const options = parseDaemonArguments(forwarded);

  if (options.help) {
    console.log(
      'Usage: shared-backend [--root ABSOLUTE_PATH] [--resources ABSOLUTE_PATH] [--port PORT]\nDefaults: ~/.config/visor, application resources and port 3141 for a new profile. No execution permissions are granted by these options.',
    );

    return;
  }

  if (!runtime.compiled && !process.execArgv.includes('--no-env-file')) {
    throw new Error('Backend requires --no-env-file.');
  }

  if (!environmentReady) {
    return enterOwnerEnvironment((shellMs) => [
      ...(runtime.compiled ? compiledBackendArguments() : [...process.execArgv, import.meta.path]),
      readyFlagWithTiming(ENVIRONMENT_READY, shellMs),
      ...forwarded,
    ]);
  }

  return startLoadedDaemon(options, loaded, runtime);
};

export const runDaemonMain = async (args: string[], runtime: DaemonRuntime = {}) => {
  let entry: DesktopServerEntry | undefined;
  let finishPrune: (() => Promise<void>) | undefined;

  try {
    finishPrune = await runBackendDaemon(
      args,
      (loaded) => {
        entry = loaded;
      },
      runtime,
    );
  } catch (error) {
    const { configureLogging } = await import('../logging/logging');

    await configureLogging();

    if (error instanceof BackendStartupRefusalError) {
      logger.fatal('{reason}', { reason: error.message });
    } else {
      logger.fatal(
        'Visor backend could not start or close safely. Check owner login shell configuration, the private profile and port configuration. {reason}',
        { reason: error instanceof Error ? error.message : '' },
      );
    }

    process.exitCode = 1;

    // oxlint-disable-next-line visor/comments -- an open timer or socket keeps a Bun process running after its main module ends
    // A failed start has already closed any runtime it began, and what it loaded, like a profile another
    // backend holds, can keep it open.
    process.exit();
  }

  // Once the runtime has ended, open connector sockets would otherwise keep this alive.
  void entry?.runtimeEnded().then(() => process.exit());

  if (finishPrune) {
    void finishPrune().catch((error: unknown) => {
      logger.warning('Visor could not finish removing pruned backups: {reason}', {
        reason: error instanceof Error ? error.message : String(error),
      });
    });
  }
};

if (import.meta.main) {
  process.umask(0o077);
  await runDaemonMain(process.argv.slice(2));
}
