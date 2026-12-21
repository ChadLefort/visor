import { RELEASE_VERSION } from '@visor/shared/build/build-version';
import type { LocalLaunchErrorCode } from '@visor/shared/build/desktop-runtime';

import { builtFrom } from '~/server/runtime/build-version';

import { backendDaemonPath } from './arguments';
import { BackendCliError } from './cli-error';
import type { BackendClient } from './control';
import { bundledKeeper, ensureBackend, spawnDaemon } from './launch';
import { BackendStartupRefusalError } from './startup-error';

type LaunchOptions = { root: string; resourcesPath: string; log: (message: string) => void };

const RELEASE = new RegExp(`^(${RELEASE_VERSION.source.slice(1, -1)}) \\(`);

const release = (build: string | undefined) =>
  RELEASE.exec(build ?? '')?.[1]
    ?.split('.')
    .map(Number);

const isNewerBuild = (backend: string | undefined, app: string) => {
  const [theirs, ours] = [release(backend), release(app)];

  if (!theirs || !ours) return false;

  for (let index = 0; index < 3; index += 1) {
    const difference = (theirs[index] ?? 0) - (ours[index] ?? 0);

    if (difference) return difference > 0;
  }

  return false;
};

const failure = (
  log: LaunchOptions['log'],
  code: LocalLaunchErrorCode,
  message: string,
  cause?: unknown,
) => {
  log(JSON.stringify({ error: { code, message } }));

  return new BackendCliError(message, { cause });
};

const startBackend = async ({ root, resourcesPath, log }: LaunchOptions) => {
  try {
    return await ensureBackend(
      { root, resourcesPath, daemonPath: await backendDaemonPath(resourcesPath) },
      { spawn: spawnDaemon(await bundledKeeper()) },
    );
  } catch (error) {
    const refused = error instanceof BackendStartupRefusalError;
    const message = error instanceof Error ? error.message : 'Visor backend could not start.';

    throw failure(log, refused ? 'refused' : 'start-failed', message, error);
  }
};

const assertNotNewer = async (backend: BackendClient, { resourcesPath, log }: LaunchOptions) => {
  const app = await builtFrom(resourcesPath);

  if (isNewerBuild(backend.build, app)) {
    throw failure(
      log,
      'newer-backend',
      `Visor ${backend.build} already runs for this profile, newer than this app's ${app}. Update this app; the newer Visor keeps running.`,
    );
  }
};

export const launchBackend = async (options: LaunchOptions) => {
  const backend = await startBackend(options);

  await assertNotNewer(backend, options);

  const { claim, expiresAt } = await backend.claimSession().catch((error: unknown) => {
    throw failure(
      options.log,
      'no-claim',
      'Visor is running but signs this app in only with the owner password.',
      error,
    );
  });

  options.log(JSON.stringify({ origin: backend.origin, claim, expiresAt }));
};
