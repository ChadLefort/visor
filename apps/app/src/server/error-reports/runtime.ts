import { getLogger } from '@logtape/logtape';
import { isReleaseBuild } from '@visor/shared/build/build-version';

import { startupBuild } from '~/server/runtime/startup-timing';
import type { SettingsRepository } from '~/server/settings/repository';

import { errorReporter } from './reporter';
import { errorReportsState, sentryOrigin } from './status';

const logger = getLogger(['visor', 'error-reports']);

const currentBuild = () => {
  const name = startupBuild() ?? 'from source';

  return { name, release: isReleaseBuild(name) };
};

export const createErrorReports = (
  settings: Pick<SettingsRepository, 'read' | 'watch'>,
  env: NodeJS.ProcessEnv = process.env,
) => {
  // Snapshot env once at startup so later process.env edits only apply after restart.
  const started = { ...env };
  const build = currentBuild();
  const stateOf = (enabled: boolean | undefined) => errorReportsState(enabled, build, started);

  const reporting = (enabled: boolean | undefined) => {
    const { server } = stateOf(enabled);

    return server && { ...server, load: () => import('@sentry/bun') };
  };

  void settings
    .read()
    .then(({ settings: saved }) => errorReporter.apply(reporting(saved.errorReports)))
    .catch((error: unknown) => {
      logger.warning('Initial error report settings could not be read: {error}', { error });
    });

  const stop = settings.watch((saved) => void errorReporter.apply(reporting(saved.errorReports)));

  return {
    status: async () => stateOf((await settings.read()).settings.errorReports).status,
    origin: sentryOrigin(build.release, started),
    close: async () => {
      stop();
      await errorReporter.apply(undefined);
    },
  };
};
