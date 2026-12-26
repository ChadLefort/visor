import type { LocalLaunchErrorCode } from '@visor/shared/build/desktop-runtime';
import type { LocalLaunchReply } from '@visor/shared/build/local-launch';

import { builtFrom, isNewerBuild } from '~/server/runtime/build-version';

import { backendDaemonPath } from './arguments';
import { BackendCliError } from './cli-error';
import type { BackendClient } from './control';
import { bundledKeeper, ensureBackend, spawnDaemon } from './launch';
import { BackendStartupRefusalError } from './startup-error';

type LaunchOptions = { root: string; resourcesPath: string; log: (message: string) => void };

const reply = (log: LaunchOptions['log'], answer: LocalLaunchReply) => log(JSON.stringify(answer));

const failure = (
  log: LaunchOptions['log'],
  code: LocalLaunchErrorCode,
  message: string,
  cause?: unknown,
) => {
  reply(log, { error: { code, message } });

  return new BackendCliError(message, { cause });
};

const startBackend = async ({ root, resourcesPath, log }: LaunchOptions) => {
  let started = false;

  try {
    const backend = await ensureBackend(
      { root, resourcesPath, daemonPath: await backendDaemonPath(resourcesPath) },
      {
        spawn: spawnDaemon(await bundledKeeper()),
        onSpawned: () => {
          started = true;
        },
      },
    );

    return { backend, started };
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
  const { backend, started } = await startBackend(options);

  await assertNotNewer(backend, options);

  const { claim, expiresAt } = await backend.claimSession().catch((error: unknown) => {
    throw failure(
      options.log,
      'no-claim',
      'Visor is running but signs this app in only with the owner password.',
      error,
    );
  });

  reply(options.log, { origin: backend.origin, claim, expiresAt, started });
};
