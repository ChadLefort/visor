import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

// Bun caches os.homedir() at startup; reading HOME first keeps Node's semantics for test homes.
export const homeDirectory = (env: NodeJS.ProcessEnv = process.env) => env.HOME || homedir();

export const piAgentDir = (env: NodeJS.ProcessEnv = process.env) => {
  const configured = env.PI_CODING_AGENT_DIR;

  if (!configured) return join(homeDirectory(env), '.pi', 'agent');

  if (configured === '~') return homeDirectory(env);

  if (configured.startsWith('~/')) return join(homeDirectory(env), configured.slice(2));

  return configured;
};

export const claudeDirectory = (env: NodeJS.ProcessEnv = process.env) =>
  env.CLAUDE_CONFIG_DIR || join(homeDirectory(env), '.claude');

export const codexDirectory = (env: NodeJS.ProcessEnv = process.env) =>
  env.CODEX_HOME || join(homeDirectory(env), '.codex');

export const directoryOrHome = async (directory: string | undefined, home = homeDirectory()) => {
  const present =
    directory &&
    (await stat(directory).then(
      (info) => info.isDirectory(),
      () => false,
    ));

  return present ? directory : home;
};
