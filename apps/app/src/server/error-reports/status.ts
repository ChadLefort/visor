import { type ErrorReportsStatus, REPORTING_OFF_VARIABLES } from '@visor/shared/error-reports';

import { sentryAddresses } from './addresses';

// The convention for these variables: set to anything but empty, 0 or false.
const isSet = (value: string | undefined) =>
  value !== undefined && !['', '0', 'false'].includes(value.trim().toLowerCase());

const blockedBy = (env: NodeJS.ProcessEnv) =>
  REPORTING_OFF_VARIABLES.find((name) => isSet(env[name]));

type Build = {
  /** What the backend runs, like `0.1.0 (abc123def)`. */
  name: string;
  /** Whether it's a release build, which carries Visor's own Sentry addresses. */
  release: boolean;
};

/**
 * Whether reports are sent: the one place that decides. Read from the environment each time, so
 * a variable set in the owner's shell counts from the backend's next start. `status` is what
 * clients are told, and `server` is the address only this backend reports to.
 */
export const errorReportsState = (
  enabled: boolean | undefined,
  build: Build,
  env: NodeJS.ProcessEnv = process.env,
): {
  status: ErrorReportsStatus;
  server?: { dsn: string; release: string; environment: string };
} => {
  const { server, ...clients } = sentryAddresses(env, build.release);

  if (!server && !clients.web && !clients.ios) return { status: { state: 'unavailable' } };

  const variable = blockedBy(env);

  if (variable) return { status: { state: 'blocked', variable } };

  if (!enabled) return { status: { state: 'off' } };

  const release = `visor@${build.name}`;
  const environment = build.release ? 'production' : 'development';

  return {
    status: { state: 'on', release, environment, dsn: clients },
    ...(server ? { server: { dsn: server, release, environment } } : {}),
  };
};

/**
 * The one origin the web's reports go to, which a page's connect-src names whenever reports could
 * be turned on, so turning them on needs no page reload.
 */
export const sentryOrigin = (release: boolean, env: NodeJS.ProcessEnv = process.env) => {
  const { web } = sentryAddresses(env, release);

  return web && !blockedBy(env) ? URL.parse(web)?.origin : undefined;
};
