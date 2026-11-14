import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';

// Where the owner keeps Git's config, so a tool's own git reads what the owner's does.
const GIT_CONFIG_PLACES = ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM', 'GIT_CONFIG_NOSYSTEM'];

// Project tools get their toolchain environment, not the backend's credentials or overrides.
export const safeEnvironment = (env: NodeJS.ProcessEnv = process.env): Record<string, string> => ({
  PATH: env.PATH ?? '',
  HOME: env.HOME ?? '',
  TMPDIR: env.TMPDIR ?? '',
  LANG: env.LANG ?? 'en_US.UTF-8',
  ...Object.fromEntries(
    GIT_CONFIG_PLACES.flatMap((name) => (env[name] ? [[name, env[name]]] : [])),
  ),
});

/**
 * What only the owner sets for this backend: `VISOR_CLI_PATH`, which visor it runs, and
 * `VISOR_CLI_ENTRY` and `VISOR_CLI_OUT`, which outside visor `cli:build` builds. Each is unset,
 * since a spawn skips a variable set to undefined, in every chat's shell and in `visor managed`
 * runs, so an agent's build or dev server in a Visor checkout never reaches the owner's visor.
 */
export const BACKEND_ONLY_ENVIRONMENT: Readonly<Record<string, undefined>> = {
  VISOR_CLI_PATH: undefined,
  VISOR_CLI_ENTRY: undefined,
  VISOR_CLI_OUT: undefined,
};

/** A chat's shell: the backend's environment without what only the backend reads. */
export const chatShell = (cwd: string) =>
  new NodeExecutionEnv({ cwd, shellEnv: BACKEND_ONLY_ENVIRONMENT });
