import { accessSync, constants, existsSync, statSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';

import { runningBundle } from '@/server/runtime/app-bundle';

/**
 * The visor the owner names with `VISOR_CLI_PATH`, as given. `cliExecutable` checks it before
 * running it; the sandbox protects it as named, even while it can't run.
 */
export const namedCli = (env: NodeJS.ProcessEnv = process.env) => env.VISOR_CLI_PATH || undefined;

/**
 * What's wrong with the owner's own visor, from `VISOR_CLI_PATH`. Anything but an absolute path to
 * an executable file is an error rather than a reason to run another visor; `~` is a relative path
 * here, since no shell expands it.
 */
const ownCliProblem = (named: string) => {
  if (!isAbsolute(named)) return `VISOR_CLI_PATH has to be an absolute path, and ${named} isn't.`;

  const file = statSync(named, { throwIfNoEntry: false });

  if (!file) return `VISOR_CLI_PATH names ${named}, which doesn't exist.`;

  if (!file.isFile()) return `VISOR_CLI_PATH names ${named}, which isn't a file.`;

  try {
    accessSync(named, constants.X_OK);
  } catch {
    return `VISOR_CLI_PATH names ${named}, which isn't executable.`;
  }

  return undefined;
};

/**
 * Visor's own CLI: the one the owner names with `VISOR_CLI_PATH`, else the app's bundled copy, else
 * the one this checkout built. Never one on PATH.
 */
export const cliExecutable = (
  from = import.meta.dir,
  bundled = runningBundle().tools,
  named = namedCli(),
) => {
  if (named) {
    const problem = ownCliProblem(named);

    if (problem) throw new Error(problem);

    return named;
  }

  if (bundled) return join(bundled, 'visor');

  for (let root = from; ; root = dirname(root)) {
    if (existsSync(join(root, 'apps', 'cli', 'package.json')))
      return join(root, 'apps', 'cli', 'dist', 'visor');

    if (dirname(root) === root) break;
  }

  throw new Error('Cannot locate the visor CLI. In a checkout, run bun run cli:build.');
};

/**
 * Visor's CLI with a key for this build of it, which a rebuild or an app update changes, so what
 * it answered can be kept until then. Undefined when there's no CLI, or it was never built.
 */
export const cliBuild = async (find: () => string = () => cliExecutable()) => {
  let executable: string;

  try {
    executable = find();
  } catch {
    // A checkout without a built CLI, or an unusable VISOR_CLI_PATH, has nothing to ask.

    return undefined;
  }

  const file = await stat(executable).catch(
    () => /* An unbuilt CLI has nothing to ask. */ undefined,
  );

  if (!file?.isFile()) return undefined;

  return { executable, build: `${executable}\0${file.mtimeMs}\0${file.size}` };
};

/** Which visor the app runs, for Settings, and why it can't run it when it can't. */
export type CliInUse = ({ source: 'bundled' | 'checkout' } | { source: 'own'; path: string }) & {
  problem?: string;
};

const UNBUILT = {
  bundled: "The app's copy of visor is missing. Reinstall Visor.",
  checkout: "This checkout's visor isn't built yet. Run bun run cli:build.",
};

export const cliInUse = async (
  from = import.meta.dir,
  bundled = runningBundle().tools,
  named = namedCli(),
): Promise<CliInUse> => {
  if (named) {
    const problem = ownCliProblem(named);

    return { source: 'own', path: named, ...(problem ? { problem } : {}) };
  }

  const source = bundled ? 'bundled' : 'checkout';
  const built = await cliBuild(() => cliExecutable(from, bundled, named));

  return built ? { source } : { source, problem: UNBUILT[source] };
};
