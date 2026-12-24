import { dirname, resolve } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { compiledBackendArguments, isCompiled } from '@visor/shared/build/bun-executable.node';
import { isSafeNext } from '@visor/shared/link/link';
import { RequestError } from '@visor/shared/responses';

import { createApiHandler } from '~/server/api/api';
import { chooseTheme } from '~/server/appearance/appearance';
import {
  BrowserHandoffCleanupError,
  createBrowserHandoff,
} from '~/server/auth/launch/browser-handoff';
import { prepareLocalProfile } from '~/server/auth/profiles/prepared-profile';
import type { PreparedLocalProfile } from '~/server/auth/profiles/prepared-profile';
import { prepareWebLocalProfile } from '~/server/auth/profiles/web-profile';
import { assertSafeBinding } from '~/server/auth/service';
import type { OwnedStore } from '~/server/database/owned-store';
import { sharedProfilePaths } from '~/server/database/profile-paths';
import { createSecretRows } from '~/server/database/secret-rows';
import { createAvatarRows } from '~/server/git/avatar-rows';
import { ownerJira } from '~/server/jira/owner-jira';
import { startBackendControl } from '~/server/local-backend/control';
import { watchLocalNetworkAfterLogin } from '~/server/local-backend/local-network';
import { createBackendRestart } from '~/server/local-backend/restart';
import { configureLogging } from '~/server/logging/logging';
import { createMcpClientRows } from '~/server/mcp/client-rows';
import { releaseSource } from '~/server/new-release/check';
import { hostDesk } from '~/server/push/desk';
import { openApplication } from '~/server/runtime/application';
import type { Config } from '~/server/runtime/config';
import { logLaunchTiming } from '~/server/runtime/launch-timing';
import type { ApplicationOptions } from '~/server/runtime/options';
import {
  logStartupTiming,
  markStartup,
  startupBuild,
  timeStartup,
  timeStartupAsync,
} from '~/server/runtime/startup-timing';
import { vmFolder } from '~/server/runtime/vm-folder';
import { createSharingRuntime } from '~/server/sharing/sharing-runtime';
import { parseSharingOptions } from '~/server/sharing/sharing-schemas';
import { createKeptUsageRows } from '~/server/usage-history/kept-rows';

const logger = getLogger(['visor', 'runtime']);
const authLogger = getLogger(['visor', 'auth']);
const sharingLogger = getLogger(['visor', 'sharing']);

type Runtime = {
  app: Awaited<ReturnType<typeof openApplication>>;
  api: ReturnType<typeof createApiHandler>;
  store: OwnedStore;
  auth: PreparedLocalProfile['auth'];
  profile: PreparedLocalProfile;
};

type RuntimeState = {
  config?: Config;
  opening?: Promise<Runtime>;
  closing?: Promise<void>;
  draining?: Promise<void>;
  control?: Awaited<ReturnType<typeof startBackendControl>>;
  controlOpening?: Promise<Awaited<ReturnType<typeof startBackendControl>>>;
  backendRoot?: string;
  sharing?: ReturnType<typeof createSharingRuntime>;
  close?: () => Promise<void>;
  onClose?: () => void | Promise<void>;
  stopped: boolean;
  signals: boolean;
  listenerBound?: boolean;
  abort?: AbortController;
  database?: string;
  profile?: PreparedLocalProfile;
  browserLaunch?: Promise<Awaited<ReturnType<typeof createBrowserHandoff>> | undefined>;
  // A startup whose cleanup failed, so it still owns the profile.
  startupRetained?: unknown;
  restart: RestartState;
  listening?: ReturnType<typeof Promise.withResolvers<void>>;
  modelWarmup?: ReturnType<typeof setTimeout>;
};

type RestartState = {
  enabled: boolean;
  replacing: boolean;
  sharing?: string;
  ended: ReturnType<typeof Promise.withResolvers<void>>;
};

declare global {
  // Vite reloads server modules. The process, not a module instance, owns SQLite.
  var __visorRuntime: RuntimeState | undefined;
}

const state = (globalThis.__visorRuntime ??= {
  stopped: false,
  signals: false,
  restart: { enabled: false, replacing: false, ended: Promise.withResolvers<void>() },
});

// A state kept across Vite's reloads may predate it.
const listening = () => (state.listening ??= Promise.withResolvers<void>());

const RESTART_SHARING = 'VISOR_RESTART_SHARING';

// oxlint-disable-next-line visor/comments -- External pi-coding-agent parses synchronously (~190 ms) on first dynamic import
// Let the control socket answer and serve the initial page and static assets before starting the
// blocking Pi import; requests that need models sooner wake loading immediately via whenLoaded().
const MODEL_WARMUP_DELAY_MS = 80;

export const getRuntimeConfig = () => {
  if (state.stopped || !state.config) {
    throw new Error('Visor must initialize its private owner profile before serving.');
  }

  return state.config;
};

const drainRuntime = (): Promise<void> => {
  if (state.draining) {
    return state.draining;
  }

  state.stopped = true;
  clearTimeout(state.modelWarmup);
  state.modelWarmup = undefined;
  state.abort?.abort();

  const errors: unknown[] = [];
  const sharingClosing = state.sharing?.close();

  state.draining = Promise.resolve().then(async () => {
    try {
      await sharingClosing;
    } catch (error) {
      errors.push(error);
    }

    try {
      await state.onClose?.();
    } catch (error) {
      errors.push(error);
    }

    if (state.opening) {
      const runtime = await state.opening.catch(() => undefined);

      if (state.startupRetained) {
        errors.push(state.startupRetained);
      }

      if (runtime) {
        try {
          await (await state.browserLaunch)?.dispose();
        } catch (error) {
          errors.push(error);
        }

        runtime.auth.close();

        for (const close of [() => runtime.api.close(), () => runtime.app.close()]) {
          try {
            await close();
          } catch (error) {
            errors.push(error);
          }
        }

        // A failed drain cannot prove that no consumer still needs the owned connection.
        if (!errors.length) {
          await runtime.profile.close();
        }
      }
    }

    if (errors.length) {
      throw new AggregateError(errors, 'Visor could not close cleanly.');
    }
  });

  return state.draining;
};

const endIfNotRestarting = () => {
  if (!state.restart.replacing) {
    state.restart.ended.resolve();
  }
};

/**
 * Settles once the runtime has drained and its control has closed, by a signal or `backend:stop`,
 * so the daemon can end the process: Discord's, Home Assistant's and other open sockets would
 * otherwise keep it alive. A restart replaces the process instead, and a drain that fails keeps
 * ownership, so neither settles it.
 */
export const runtimeEnded = () => state.restart.ended.promise;

export const closeRuntime = (): Promise<void> =>
  (state.closing ??= drainRuntime().then(async () => {
    const control = await state.controlOpening?.catch(() => undefined);

    await (control ?? state.control)?.close();
    endIfNotRestarting();
  }));

state.close = closeRuntime;

const closeInBackground = () => {
  void closeRuntime().catch(() => {
    logger.error('Visor could not close its private storage cleanly.');
    process.exitCode = 1;
  });
};

const backendRestart = createBackendRestart({
  available: () => state.restart.enabled && typeof process.execve === 'function',
  close: async () => {
    const sharing = state.sharing?.options();

    state.restart.sharing = sharing ? JSON.stringify(sharing) : undefined;
    state.restart.replacing = true;
    await closeRuntime();
  },
  replace: () => {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    );

    if (state.restart.sharing) {
      env[RESTART_SHARING] = state.restart.sharing;
    } else {
      delete env[RESTART_SHARING];
    }

    if (typeof process.execve !== 'function') {
      throw new Error('process.execve is not available in this runtime.');
    }

    // oxlint-disable-next-line visor/comments -- Bun quirk seen by running a compiled build
    // A compiled build's argv[1] is its embedded entry, which it adds again on its own, and a
    // program file isn't among its arguments.
    const args = isCompiled()
      ? [...compiledBackendArguments(), ...process.argv.slice(2)]
      : [...process.execArgv, ...process.argv.slice(1)];

    process.execve(process.execPath, [process.execPath, ...args], env);
  },
});

// Only production launchers opt in; Vite and demo processes must not replace themselves.
export const enableRuntimeRestart = () => {
  state.restart.enabled = true;
};

export const onRuntimeClose = (callback: () => void | Promise<void>) => {
  state.onClose = callback;
};

type RuntimeOptions = {
  database?: string;
  profile?: PreparedLocalProfile;
  backendRoot?: string;
  overrides?: Partial<ApplicationOptions>;
};

const backendRootFor = (database: string, options?: RuntimeOptions) => {
  if (options?.backendRoot) {
    return resolve(options.backendRoot);
  }

  if (database === resolve(sharedProfilePaths().database)) {
    return dirname(database);
  }
};

const claimProfile = (options?: RuntimeOptions) => {
  state.database = resolve(
    options?.profile?.store.path ??
      options?.database ??
      process.env.VISOR_DATABASE ??
      sharedProfilePaths().database,
  );
  state.profile = options?.profile;
  state.backendRoot = backendRootFor(state.database, options);
};

const closeOnSignals = () => {
  if (state.signals) {
    return;
  }

  state.signals = true;

  process.once('SIGINT', closeInBackground);
  process.once('SIGTERM', closeInBackground);
};

const openProfile = async (options?: RuntimeOptions) => {
  const onCompromised = () => {
    logger.fatal('Visor storage lock lost. Stopping the server.');
    process.exitCode = 1;
    closeInBackground();
  };

  const profile =
    options?.profile ??
    (await (options?.database
      ? prepareLocalProfile({ database: options.database, onCompromised })
      : prepareWebLocalProfile({ database: process.env.VISOR_DATABASE, onCompromised })));

  state.profile = profile;

  const { store } = profile;

  state.database = store.path;

  if (state.backendRoot) {
    if (options?.backendRoot && resolve(options.backendRoot, 'state.sqlite') !== store.path) {
      await profile.close();
      throw new Error('Backend control requires the canonical shared profile.');
    }

    state.backendRoot = dirname(store.path);
  }

  return profile;
};

const openRuntimeApplication = async (
  { store, auth, settings, configuration: config }: PreparedLocalProfile,
  options: RuntimeOptions | undefined,
  signal: AbortSignal,
) =>
  openApplication({
    ...ownerJira(),
    config,
    storage: await store.openStorage(),
    signal,
    settings,
    secrets: createSecretRows(store),
    gitAvatars: { rows: createAvatarRows(store) },
    mcpClients: createMcpClientRows(store),
    keptUsage: createKeptUsageRows(store),
    owner: auth.owner,
    linkedProfile: {
      fields: auth.linkedFields(),
      issueClaim: auth.issueLinkedClaim,
      watch: auth.watchLinkedFields,
    },
    backendRestart,
    // Pi's models load once the listener and control socket are up, so they never hold up the
    // window; anything that asks for them sooner gets them sooner.
    modelsAfter: listening().promise,
    lanAddress: () => state.sharing?.address(),
    frameLan: () => state.sharing?.address(),
    siteHost: () => state.sharing?.siteHost(),
    desk: hostDesk(),
    releases: releaseSource(
      { build: startupBuild(), inVm: vmFolder() !== undefined },
      listening().promise,
    ),
    // Only a backend has a LAN listener, made once its control socket starts.
    ...(state.backendRoot
      ? {
          sharing: {
            share: (sharingOptions) =>
              state.sharing
                ? state.sharing.share(sharingOptions)
                : Promise.reject(new Error('LAN sharing is unavailable.')),
            unshare: () => state.sharing?.unshare() ?? Promise.resolve({ state: 'off' as const }),
            status: () => state.sharing?.status() ?? { state: 'off' },
            options: () => state.sharing?.options(),
          },
        }
      : {}),
    ...options?.overrides,
  });

const abandonStartup = async (
  error: unknown,
  profile: PreparedLocalProfile,
  api: Runtime['api'] | undefined,
  app: Runtime['app'] | undefined,
): Promise<never> => {
  const errors = [error];

  profile.auth.close();

  for (const close of [() => api?.close(), () => app?.close()]) {
    try {
      await close();
    } catch (error) {
      errors.push(error);
    }
  }

  if (errors.length === 1) {
    try {
      await profile.close();
    } catch (error) {
      errors.push(error);
    }
  }

  const failure = new AggregateError(errors, 'Visor startup failed.', { cause: error });

  // Cleanup that failed keeps ownership, so a later drain can't report this startup closed.
  if (errors.length > 1) {
    state.startupRetained = failure;
  }

  throw failure;
};

const startRuntime = async (
  profile: PreparedLocalProfile,
  options: RuntimeOptions | undefined,
  signal: AbortSignal,
): Promise<Runtime> => {
  const { store, auth, configuration: config } = profile;
  let app: Runtime['app'] | undefined;
  let api: Runtime['api'] | undefined;

  try {
    signal.throwIfAborted();
    assertSafeBinding(config, await auth.metadata());
    signal.throwIfAborted();

    const opened = await openRuntimeApplication(profile, options, signal);

    app = opened;
    signal.throwIfAborted();
    api = timeStartup('api', () => createApiHandler(opened, config, auth));
    void app.harness.closed.then((result) => {
      if (result.kind === 'failed') {
        logger.fatal('Visor storage failed. Stopping the server; restart to recover.');
        process.exitCode = 1;
        closeInBackground();
      }
    });
    signal.throwIfAborted();
    state.config = config;
    void opened.background
      .refresh()
      .catch(() => logger.error('Visor could not update its login agent.'));
    void watchLocalNetworkAfterLogin(signal).catch((error: unknown) =>
      logger.warning('Visor could not check the local network after login: {error}', { error }),
    );
    logger.info('Visor: {origin}', { origin: config.origin });

    return { app, api, store, auth, profile };
  } catch (error) {
    return abandonStartup(error, profile, api, app);
  }
};

const openRuntime = async (options: RuntimeOptions | undefined, signal: AbortSignal) => {
  await configureLogging();

  return startRuntime(await openProfile(options), options, signal);
};

export const getRuntime = (options?: RuntimeOptions): Promise<Runtime> => {
  if (state.stopped) {
    return Promise.reject(new Error('Dashboard is shutting down.'));
  }

  if (state.opening) {
    if (
      (options?.database && resolve(options.database) !== state.database) ||
      (options?.profile && options.profile !== state.profile) ||
      (options?.backendRoot && resolve(options.backendRoot) !== state.backendRoot)
    ) {
      return Promise.reject(new Error('This process already owns another profile.'));
    }

    return state.opening;
  }

  if (
    options?.profile &&
    options.database &&
    resolve(options.database) !== options.profile.store.path
  ) {
    return Promise.reject(
      new Error('Prepared profile and database must identify the same profile.'),
    );
  }

  claimProfile(options);
  state.abort = new AbortController();

  const signal = state.abort.signal;

  process.umask(0o077);
  closeOnSignals();
  state.opening = openRuntime(options, signal).catch((error: unknown) => {
    state.config = undefined;
    logger.error('Visor could not start: {reason}', {
      reason: error instanceof Error ? error.message : String(error),
    });
    throw new Error(
      'Visor could not initialize its private profile. Run local owner setup before starting Visor.',
      { cause: error },
    );
  });

  return state.opening;
};

export const openRuntimeBrowserAfterListen = (options?: {
  directory: string;
  uid: number;
  openFile?: (path: string) => Promise<void>;
}) => {
  if (state.stopped) {
    return Promise.reject(new Error('Visor is shutting down.'));
  }

  if (!state.listenerBound) {
    return Promise.reject(new Error('Mac sign-in requires the owned listener to be ready.'));
  }

  return (state.browserLaunch ??= (async () => {
    const runtime = await getRuntime();

    state.abort?.signal.throwIfAborted();

    if ((await runtime.auth.metadata()).localTrust !== 'enabled') {
      authLogger.warning('Mac sign-in is unavailable. Open Visor and sign in with your password.');

      return;
    }

    const uid = process.getuid?.();

    if (!options && uid === undefined) {
      throw new Error('Mac sign-in is unavailable.');
    }

    const handoff = await createBrowserHandoff(
      runtime.auth,
      options ?? {
        directory: sharedProfilePaths().launches,
        uid: uid ?? -1,
      },
    );

    if (state.stopped) {
      try {
        await handoff.dispose();
      } catch {
        throw new BrowserHandoffCleanupError('The private browser handoff could not close safely.');
      }
    }

    return handoff;
  })().catch((error: unknown) => {
    if (error instanceof BrowserHandoffCleanupError) {
      throw error;
    }

    authLogger.warning('Mac sign-in could not open. Use your password at the configured address.');

    return undefined;
  }));
};

const startControl = async (runtime: Runtime, root: string) => {
  state.sharing ??= timeStartup('sharing', () =>
    createSharingRuntime({
      root,
      privateOrigin: getRuntimeConfig().origin,
      assertOwner: runtime.store.assertOwner,
      metadata: () => runtime.auth.metadata(),
      issue: (hostname) => runtime.app.sharing.serverCertificate(hostname),
    }),
  );
  state.controlOpening = startBackendControl({
    root,
    database: runtime.store.path,
    origin: getRuntimeConfig().origin,
    build: startupBuild(),
    assertOwner: runtime.store.assertOwner,
    issueClaim: async () => {
      if (state.stopped || (await runtime.auth.metadata()).localTrust !== 'enabled') {
        throw new Error('Private local owner launch is unavailable.');
      }

      return runtime.auth.issuePrivateClaim();
    },
    sharing: {
      share: (options, atLaunch) => {
        if (state.stopped) {
          return Promise.reject(new Error('Backend is shutting down.'));
        }

        return runtime.app.sharing.fromControl(options, atLaunch);
      },
      unshare: () => (state.sharing ? state.sharing.unshare() : Promise.resolve({ state: 'off' })),
      status: () => state.sharing?.status() ?? { state: 'off' },
    },
    appearance: {
      read: () => runtime.app.settings.appearance.read(),
      choose: (theme) => chooseTheme(runtime.app.settings.appearance, theme),
    },
    instances: runtime.app.checkInstances,
    instanceList: runtime.app.settings.instances,
    signInInstance: async ({ url, next }) => {
      try {
        return (await runtime.app.link.signIn({ url, next })).url;
      } catch (error) {
        if (error instanceof RequestError && error.code === 'unavailable') return undefined;

        const online = await runtime.app.instances.check(url).catch(() => false);

        return online ? `${url}${next && isSafeNext(next) ? next : '/'}` : undefined;
      }
    },
    usage: () => runtime.app.models.usage(),
    launchTiming: (timing) => {
      logLaunchTiming(timing);

      if (timing.environment) {
        runtime.app.background.noteLaunch(timing.environment);
      }
    },
    paneHost: () => runtime.app.lentPanes.address(),
    paneSeen: (seen) => runtime.app.lentPanes.seen(seen),
    mcpClients: runtime.app.mcpTokens.clients,
    newRelease: runtime.app.newRelease.current,
    // The control transport drains itself after its shutdown response has flushed.
    shutdown: drainRuntime,
    closed: endIfNotRestarting,
  });

  const opening = state.controlOpening;

  state.control = await timeStartupAsync('control files', () => opening);

  const sharing = process.env[RESTART_SHARING];

  delete process.env[RESTART_SHARING];

  if (state.restart.enabled && sharing) {
    await state.sharing.share(parseSharingOptions(JSON.parse(sharing))).catch((error: unknown) => {
      sharingLogger.error('Visor could not turn LAN sharing back on: {reason}', {
        reason: error instanceof Error ? error.message : 'unknown error',
      });
    });
  }

  void runtime.app.sharing.resume();
};

// Only bind after the real profile/auth is ready. A collision is terminal, never adoption.
const closeAfterBindFailure = async (bindError: unknown) => {
  try {
    await closeRuntime();
  } catch (error) {
    throw new AggregateError([bindError, error], 'Visor could not bind or close cleanly.', {
      cause: error,
    });
  }
};

export const bindRuntimeListener = async <T>(bind: () => T): Promise<T> => {
  try {
    const runtime = await getRuntime();

    assertSafeBinding(getRuntimeConfig(), await runtime.auth.metadata());
    state.abort?.signal.throwIfAborted();

    const listener = await bind();

    markStartup('listening');

    state.abort?.signal.throwIfAborted();
    await timeStartupAsync('owner check', () => runtime.store.assertOwner());
    state.listenerBound = true;

    if (state.backendRoot && !state.control) {
      await startControl(runtime, state.backendRoot);
      markStartup('control socket');
    }

    logStartupTiming();
    clearTimeout(state.modelWarmup);
    state.modelWarmup = setTimeout(() => {
      state.modelWarmup = undefined;
      listening().resolve();
    }, MODEL_WARMUP_DELAY_MS);
    state.modelWarmup.unref();

    return listener;
  } catch (error) {
    await closeAfterBindFailure(error);

    throw new Error('Visor could not bind its configured listener.', { cause: error });
  }
};
