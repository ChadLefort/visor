import { dirname, isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { getLogger } from '@logtape/logtape';
import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';
import type { isApiPath } from '@visor/shared/navigation/web-shell';
import * as z from 'zod/mini';

import type { DesktopApplication } from '~/desktop/host';
import { ownedOrigin } from '~/desktop/navigation';
import { createTrustedClaim } from '~/desktop/protocol';
import type { clientAssetResponse } from '~/lib/http/client-assets.server';
import type { securityHeaders } from '~/lib/http/response.server';
import type { PreparedLocalProfile } from '~/server/auth/profiles/prepared-profile';
import type { rejectUntrustedRequest } from '~/server/auth/request-policy';
import type { framePageResponse } from '~/server/frame/page';
import { markStartup } from '~/server/runtime/startup-timing';

const logger = getLogger(['visor', 'backend']);

type DesktopStartOptions = { resourcesPath: string; profilePath: string };

// oxlint-disable-next-line visor/comments -- the desktop window uses a separate client module
// The daemon's side only: the desktop window reaches this backend through `desktop/client.ts`.
type BackendApplication = Pick<
  DesktopApplication,
  'origin' | 'claimSession' | 'rejectNewRequests' | 'close'
>;

export type DesktopServerEntry = {
  rejectUntrustedRequest: typeof rejectUntrustedRequest;
  securityHeaders: typeof securityHeaders;
  clientAssetResponse: typeof clientAssetResponse;
  framePageResponse: typeof framePageResponse;
  isApiPath: typeof isApiPath;
  default: {
    fetch: (
      request: Request,
      options: { context: { clientAddress?: string } },
    ) => Response | Promise<Response>;
  };
  startRuntime: (options: {
    profile: PreparedLocalProfile;
    backendRoot?: string;
  }) => Promise<unknown>;
  getRuntimeConfig: () => { host: string; port: number; origin: string };
  bindRuntimeListener: <T>(bind: () => T) => Promise<T>;
  onRuntimeClose: (callback: () => void | Promise<void>) => void;
  closeRuntime: () => Promise<void>;
  enableRuntimeRestart: () => void;
  runtimeEnded: () => Promise<void>;
};

const exported = <K extends keyof DesktopServerEntry>() =>
  z.custom<DesktopServerEntry[K]>((value) => typeof value === 'function');

export const DesktopServerEntrySchema = z.looseObject({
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

type DesktopListenerOptions = {
  hostname: string;
  port: number;
  idleTimeout: 0;
  maxRequestBodySize: number;
  fetch: (
    request: Request,
    server: { requestIP: (request: Request) => { address: string } | null },
  ) => Promise<Response>;
  error: () => Response;
};

type DesktopDependencies = {
  prepareProfile: (input: {
    profilePath: string;
    onCompromised: () => void;
  }) => Promise<PreparedLocalProfile>;
  loadServer: (path: string) => Promise<DesktopServerEntry>;
  listen: (options: DesktopListenerOptions) => { stop: (force: boolean) => void | Promise<void> };
};

type DesktopState = {
  accepting: boolean;
  listener: ReturnType<DesktopDependencies['listen']> | undefined;
  pendingClaim: string | undefined;
};

type DesktopConfiguration = PreparedLocalProfile['configuration'];

type ListenerContext = {
  entry: DesktopServerEntry;
  state: DesktopState;
  config: DesktopConfiguration;
  clientRoot: string;
  frameRoot: string;
};

const assertAccepting = (state: DesktopState) => {
  if (!state.accepting) {
    throw new Error('Desktop is shutting down.');
  }
};

export const listenerOptions = ({
  entry,
  state,
  config,
  clientRoot,
  frameRoot,
}: ListenerContext): DesktopListenerOptions => {
  const { rejectUntrustedRequest, securityHeaders, isApiPath } = entry;

  return {
    hostname: config.host,
    port: config.port,
    idleTimeout: 0,
    // oxlint-disable-next-line visor/comments
    // Bun refuses a body over 128 MB by default. Uploads stream to disk at any size, and JSON
    // routes read their bodies up to their own limits.
    maxRequestBodySize: Number.MAX_SAFE_INTEGER,
    async fetch(request, server) {
      if (!state.accepting) {
        return new Response('Visor is shutting down.', {
          status: 503,
          headers: securityHeaders(),
        });
      }

      const path = new URL(request.url).pathname;

      // The API checks its own Host, keys and Origin.
      if (!isApiPath(path)) {
        const rejected = rejectUntrustedRequest(request, config);

        if (rejected) {
          return rejected;
        }

        const asset =
          (await entry.framePageResponse(request, frameRoot)) ??
          (await entry.clientAssetResponse(request, clientRoot));

        if (asset) {
          return asset;
        }
      }

      return entry.default.fetch(request, {
        context: { clientAddress: server.requestIP(request)?.address },
      });
    },
    error: () =>
      new Response('Internal server error.', { status: 500, headers: securityHeaders() }),
  };
};

const desktopOrigin = (config: DesktopConfiguration) => {
  const origin = ownedOrigin(`${config.origin}/`);
  const url = new URL(origin);

  if (config.host !== '127.0.0.1' || config.port !== Number(url.port)) {
    throw new Error('Desktop listener must match its exact private loopback origin.');
  }

  return origin;
};

const assertRuntimeUnchanged = (
  entry: DesktopServerEntry,
  config: DesktopConfiguration,
  origin: string,
) => {
  const active = entry.getRuntimeConfig();

  if (active.origin !== origin || active.host !== config.host || active.port !== config.port) {
    throw new Error('Desktop runtime configuration changed during startup.');
  }
};

const createApplication = (
  entry: DesktopServerEntry,
  state: DesktopState,
  origin: string,
  rejectNewRequests: () => void,
): BackendApplication => {
  let closing: Promise<void> | undefined;

  return {
    origin,
    rejectNewRequests,
    close: () => {
      rejectNewRequests();

      return (closing ??= entry.closeRuntime());
    },
    claimSession: createTrustedClaim(
      async () => {
        const claim = state.pendingClaim;

        state.pendingClaim = undefined;

        if (!claim) {
          throw new Error('Desktop claim is unavailable.');
        }

        return { claim };
      },
      () => {
        assertAccepting(state);
      },
    ),
  };
};

const closeFailedStart = async (
  entry: DesktopServerEntry,
  transferred: boolean,
  profile: PreparedLocalProfile | undefined,
  startError: unknown,
) => {
  try {
    if (transferred) {
      await entry.closeRuntime();
    } else {
      await profile?.close();
    }
  } catch (error) {
    throw new AggregateError([startError, error], 'Desktop startup could not close safely.', {
      cause: error,
    });
  }
};

const gateRequests = (entry: DesktopServerEntry, state: DesktopState) => {
  const rejectNewRequests = () => {
    state.accepting = false;
    state.pendingClaim = undefined;
  };

  entry.onRuntimeClose(async () => {
    rejectNewRequests();
    await state.listener?.stop(true);
  });

  return rejectNewRequests;
};

export const startDesktopApplication = async (
  options: DesktopStartOptions,
  dependencies: DesktopDependencies,
): Promise<BackendApplication> => {
  if (!isAbsolute(options.resourcesPath) || !isAbsolute(options.profilePath)) {
    throw new Error('Desktop requires explicit absolute resource and private profile paths.');
  }

  const clientRoot = resolve(options.resourcesPath, DESKTOP_RUNTIME.client);
  const frameRoot = resolve(options.resourcesPath, DESKTOP_RUNTIME.frame);
  const state: DesktopState = { accepting: true, listener: undefined, pendingClaim: undefined };
  let entry: DesktopServerEntry | undefined;
  let profile: PreparedLocalProfile | undefined;
  let transferred = false;

  const rejectNewRequests = () => {
    state.accepting = false;
    state.pendingClaim = undefined;
  };

  const onCompromised = () => {
    rejectNewRequests();
    void entry?.closeRuntime().catch((error: unknown) => {
      logger.error('Visor shutdown failed; ownership retained: {error}', { error });
      process.exitCode = 1;
    });
  };

  try {
    const [serverResult, profileResult] = await Promise.allSettled([
      dependencies
        .loadServer(pathToFileURL(resolve(options.resourcesPath, DESKTOP_RUNTIME.ssr)).href)
        .then((loaded) => {
          entry = loaded;
          gateRequests(entry, state);
          markStartup('server bundle');

          return loaded;
        }),
      dependencies
        .prepareProfile({ profilePath: options.profilePath, onCompromised })
        .then((prepared) => {
          profile = prepared;
          markStartup('profile');

          return prepared;
        }),
    ]);

    if (serverResult.status === 'rejected') throw serverResult.reason;

    if (profileResult.status === 'rejected') throw profileResult.reason;

    const loadedEntry = serverResult.value;
    const loadedProfile = profileResult.value;
    const config = loadedProfile.configuration;
    const origin = desktopOrigin(config);

    assertAccepting(state);
    transferred = true;
    await loadedEntry.startRuntime({
      profile: loadedProfile,
      backendRoot: dirname(loadedProfile.store.path),
    });
    markStartup('app');
    assertRuntimeUnchanged(loadedEntry, config, origin);
    await loadedEntry.bindRuntimeListener(
      () =>
        (state.listener = dependencies.listen(
          listenerOptions({ entry: loadedEntry, state, config, clientRoot, frameRoot }),
        )),
    );
    assertAccepting(state);

    if (loadedProfile.metadata.localTrust === 'enabled') {
      state.pendingClaim = (await loadedProfile.auth.issuePrivateClaim()).claim;
    }

    assertAccepting(state);

    return createApplication(loadedEntry, state, origin, rejectNewRequests);
  } catch (error) {
    rejectNewRequests();

    if (entry) {
      await closeFailedStart(entry, transferred, profile, error);
    } else {
      await profile?.close().catch(() => {});
    }

    throw error;
  }
};
