import { isReleaseBuild } from '@visor/shared/build-version';

import { startupBuild } from '@/server/runtime/startup-timing';
import type { SettingsRepository } from '@/server/settings/repository';

import { errorReporter } from './reporter';
import { errorReportsState, sentryOrigin } from './status';

const currentBuild = () => {
  const name = startupBuild() ?? 'from source';

  return { name, release: isReleaseBuild(name) };
};

/**
 * Keeps Sentry running or stopped as the saved setting and the environment say, and says which.
 * The environment is read once, as the backend starts: a variable added to `process.env` later,
 * as when Setup refreshes the shell's, counts from the next start, for the clients and the
 * backend's own reports alike.
 */
export const createErrorReports = (
  settings: Pick<SettingsRepository, 'read' | 'watch'>,
  env: NodeJS.ProcessEnv = process.env,
) => {
  const started = { ...env };
  const build = currentBuild();
  const stateOf = (enabled: boolean | undefined) => errorReportsState(enabled, build, started);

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
    /** The one origin a page may send reports to, which its connect-src names. */
    origin: sentryOrigin(build.release, started),
    close: async () => {
      stop();
      await errorReporter.apply(undefined);
    },
  };
};
