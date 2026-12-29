import { existsSync } from 'node:fs';

import { createLoginAgent, daemonLaunch, userSystemctl } from './login-agent';
import { resolveOwnerAccount } from './owner-environment';

// oxlint-disable-next-line visor/comments -- containers have no login session
// A backend in a container has no login session of its own to start it.
const inContainer = () => existsSync('/run/.containerenv') || existsSync('/.dockerenv');

export const createBackground = () => {
  const loginAgent = createLoginAgent({
    launch: process.platform === 'linux' && inContainer() ? undefined : daemonLaunch(),
    account: resolveOwnerAccount,
    platform: process.platform,
    systemctl: userSystemctl,
  });

  return {
    refresh: loginAgent.refresh,
    status: loginAgent.status,
    setEnabled: async (enabled: boolean) => {
      if (!(await loginAgent.status()).available) return undefined;

      return loginAgent.setEnabled(enabled);
    },
  };
};

export type Background = ReturnType<typeof createBackground>;
