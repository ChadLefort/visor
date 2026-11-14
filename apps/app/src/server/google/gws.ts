import { capture } from '@/server/processes/capture';
import { homeDirectory } from '@/server/runtime/home';
import { searchPath } from '@/server/setup/search-path';

import type { GoogleAccount } from './account';

const ERROR_LIMIT = 30_000;

/** Runs one `gws` command as the agent's Google account and resolves with what it printed. */
export type GwsRunner = (
  args: string[],
  options?: { cwd?: string; signal?: AbortSignal },
) => Promise<string>;

type GwsOptions = { account: GoogleAccount; binary?: string };

// The token reaches gws through its own environment only, and it expires within the hour.
export const createGwsRunner =
  ({ account, binary }: GwsOptions): GwsRunner =>
  async (args, { cwd, signal } = {}) => {
    const executable = binary ?? Bun.which('gws', { PATH: searchPath() });

    if (!executable)
      throw new Error('Install the Google Workspace CLI (gws) on this machine first.');

    const token = await account.token(signal);

    // Stopped while the token was minted: nothing may send mail or change files after that.
    signal?.throwIfAborted();

    const { code, stdout, stderr } = await capture([executable, ...args], {
      cwd: cwd || undefined,
      env: { PATH: searchPath(), HOME: homeDirectory(), GOOGLE_WORKSPACE_CLI_TOKEN: token },
      timeout: 120_000,
      signal,
    });

    if (code !== 0)
      throw new Error(
        (stderr.trim() || stdout.trim() || `gws exited ${code}.`).slice(0, ERROR_LIMIT),
      );

    return stdout.trim();
  };
