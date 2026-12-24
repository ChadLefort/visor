import { existsSync } from 'node:fs';
import { dirname } from 'node:path';

import type { BackgroundStatus, EnvironmentNotice } from '@visor/shared/background/background';
import { unpackedDownload } from '@visor/shared/build/terminal-package.node';

import { readKeepEnvironment, writeKeepEnvironment } from '~/desktop/environment-setting';
import type { LaunchEnvironment } from '~/server/runtime/launch-timing';

import { forgetFromBackend } from './environment-copy';
import { createLoginAgent, daemonLaunch, userSystemctl } from './login-agent';
import { resolveOwnerAccount } from './owner-environment';

// oxlint-disable-next-line visor/comments -- containers have no login session
// A backend in a container has no login session of its own to start it.
const inContainer = () => existsSync('/run/.containerenv') || existsSync('/.dockerenv');

export const createBackground = () => {
  const launch = daemonLaunch();

  const loginAgent = createLoginAgent({
    launch: process.platform === 'linux' && inContainer() ? undefined : launch,
    account: resolveOwnerAccount,
    platform: process.platform,
    systemctl: userSystemctl,
  });

  let notice: EnvironmentNotice | undefined;

  // The profile the Mac app's launcher reads the environment switch from, beside its window's look.
  // Only the Mac app keeps a copy of the environment, so only its backend offers the switch.
  const launcherProfile =
    process.platform === 'darwin' && launch && !unpackedDownload(dirname(launch.daemon))
      ? launch.root
      : undefined;

  const withEnvironment = async (
    status: Omit<BackgroundStatus, 'environment' | 'keepEnvironment'>,
  ): Promise<BackgroundStatus> => ({
    ...status,
    ...(notice ? { environment: notice } : {}),
    ...(launcherProfile ? { keepEnvironment: await readKeepEnvironment(launcherProfile) } : {}),
  });

  const status = async () => withEnvironment(await loginAgent.status());

  return {
    noteLaunch: ({ from, changes, shell }: LaunchEnvironment) => {
      const unread = from === 'last launch' ? shell : undefined;

      if (changes || unread) {
        notice = { ...(changes ? { changes } : {}), ...(unread ? { unread } : {}) };
      }
    },
    refresh: loginAgent.refresh,
    status,
    setEnabled: async (enabled: boolean) => {
      if (!(await loginAgent.status()).available) return undefined;

      return withEnvironment(await loginAgent.setEnabled(enabled));
    },
    keepEnvironment: async (keep: boolean) => {
      if (!launcherProfile) return undefined;

      await writeKeepEnvironment(launcherProfile, keep);

      if (!keep) await forgetFromBackend();

      return status();
    },
  };
};

export type Background = ReturnType<typeof createBackground>;
