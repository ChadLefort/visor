import type { EnvironmentNotice } from '@visor/shared/background';

import type { LaunchEnvironment } from '@/server/runtime/launch-timing';

let notice: EnvironmentNotice | undefined;

/**
 * Keeps what a launch noticed about the login shell, for Settings, Background, for as long as this
 * backend runs: what changed since it started, or, when it started from an earlier read, that the
 * shell couldn't be read now. A backend that read the shell itself has nothing to be told.
 */
export const noteLaunchEnvironment = ({ from, changes, shell }: LaunchEnvironment) => {
  const unread = from === 'last launch' ? shell : undefined;

  if (changes || unread)
    notice = { ...(changes ? { changes } : {}), ...(unread ? { unread } : {}) };
};

/** What a launch noticed about the login shell since this backend started. */
export const environmentNotice = () => notice;
