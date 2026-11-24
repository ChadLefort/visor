import { isReleaseBuild } from '@visor/shared/build-version';

import { startupBuild } from '@/server/runtime/startup-timing';
import type { SettingsRepository } from '@/server/settings/repository';

import { errorReporter } from './reporter';
import { errorReportsState } from './status';

export const currentBuild = () => {
  const name = startupBuild() ?? 'from source';

  return { name, release: isReleaseBuild(name) };
};

/** Keeps Sentry running or stopped as the saved setting and the environment say, and says which. */
export const createErrorReports = (settings: Pick<SettingsRepository, 'read' | 'watch'>) => {
  const stateOf = (enabled: boolean | undefined) => errorReportsState(enabled, currentBuild());

  const reporting = (enabled: boolean | undefined) => {
    const { server } = stateOf(enabled);

    // Loaded only once reports are on, so Sentry's code costs nothing while they're off.
    return server && { ...server, load: () => import('@sentry/bun') };
  };

  void settings
    .read()
    .then(({ settings: saved }) => errorReporter.apply(reporting(saved.errorReports)));

  const stop = settings.watch((saved) => void errorReporter.apply(reporting(saved.errorReports)));

  return {
    status: async () => stateOf((await settings.read()).settings.errorReports).status,
    close: async () => {
      stop();
      await errorReporter.apply(undefined);
    },
  };
};
