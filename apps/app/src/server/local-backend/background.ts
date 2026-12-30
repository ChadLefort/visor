import { existsSync } from 'node:fs';

import { createLoginAgent, daemonLaunch, userSystemctl } from './login-agent';
import { resolveOwnerAccount } from './owner-environment';

// oxlint-disable-next-line visor/comments -- a container has no login session to start a backend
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
