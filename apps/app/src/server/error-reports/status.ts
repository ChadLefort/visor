import { REPORTING_OFF_VARIABLES } from '@visor/shared/error-reports/error-reports';
import type { ErrorReportsStatus } from '@visor/shared/error-reports/error-reports';

import { sentryAddresses } from './addresses';

const isSet = (value: string | undefined) =>
  value !== undefined && !['', '0', 'false'].includes(value.trim().toLowerCase());

const blockedBy = (env: NodeJS.ProcessEnv) =>
  REPORTING_OFF_VARIABLES.find((name) => isSet(env[name]));

export const sentryRelease = (build: string) => `visor@${build}`;

type Build = {
  name: string;
  release: boolean;
};

export const errorReportsState = (
  enabled: boolean | undefined,
  build: Build,
  env: NodeJS.ProcessEnv,
): {
  status: ErrorReportsStatus;
  server?: { dsn: string; release: string; environment: string };
} => {
  const { server, ...clients } = sentryAddresses(env, build.release);

  if (!server && Object.keys(clients).length === 0) return { status: { state: 'unavailable' } };

  const variable = blockedBy(env);

  if (variable) return { status: { state: 'blocked', variable } };

  if (!enabled) return { status: { state: 'off' } };

  const release = sentryRelease(build.name);
  const environment = build.release ? 'production' : 'development';

  return {
    status: { state: 'on', release, environment, dsn: clients },
    ...(server ? { server: { dsn: server, release, environment } } : {}),
  };
};

// Included in CSP connect-src whenever reports can be toggled on so enabling needs no reload.
export const sentryOrigin = (release: boolean, env: NodeJS.ProcessEnv) => {
  const { web } = sentryAddresses(env, release);

  return web && !blockedBy(env) ? URL.parse(web)?.origin : undefined;
};
