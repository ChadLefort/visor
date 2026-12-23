import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

// Bun caches os.homedir() at startup; reading HOME first keeps Node's semantics for test homes.
export const homeDirectory = (env: NodeJS.ProcessEnv = process.env) => env.HOME || homedir();

export const piAgentDir = () => {
  const configured = process.env.PI_CODING_AGENT_DIR;

  if (!configured) return join(homeDirectory(), '.pi', 'agent');

  if (configured === '~') return homeDirectory();

  if (configured.startsWith('~/')) return join(homeDirectory(), configured.slice(2));

  return configured;
};

export const directoryOrHome = async (directory: string | undefined, home = homeDirectory()) => {
  const present =
    directory &&
    (await stat(directory).then(
      (info) => info.isDirectory(),
      () => false,
    ));

  return present ? directory : home;
};
