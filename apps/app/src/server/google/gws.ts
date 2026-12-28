import { capture } from '~/lib/processes/capture';
import { searchPath, which } from '~/server/processes/search-path';
import { homeDirectory } from '~/server/runtime/home';

import type { GoogleAccount } from './account';

const ERROR_LIMIT = 30_000;

export type GwsRunner = (
  args: string[],
  options?: { cwd?: string; signal?: AbortSignal },
) => Promise<string>;

type GwsOptions = { account: GoogleAccount; binary?: string };

// The token reaches gws through its own environment only, and it expires within the hour.
export const createGwsRunner =
  ({ account, binary }: GwsOptions): GwsRunner =>
  async (args, { cwd, signal } = {}) => {
    const executable = binary ?? which('gws');

    if (!executable) {
      throw new Error('Install the Google Workspace CLI (gws) on this machine first.');
    }

    const token = await account.token(signal);

    signal?.throwIfAborted();

    const { code, stdout, stderr } = await capture([executable, ...args], {
      cwd: cwd || undefined,
      env: { PATH: searchPath(), HOME: homeDirectory(), GOOGLE_WORKSPACE_CLI_TOKEN: token },
      timeout: 120_000,
      signal,
    });

    if (code !== 0) {
      throw new Error(
        (stderr.trim() || stdout.trim() || `gws exited ${code}.`).slice(0, ERROR_LIMIT),
      );
    }

    // oxlint-disable-next-line visor/comments -- where the gws CLI writes
    // Its helpers say there's nothing to show on stderr, like an inbox without unread mail.
    return stdout.trim() || stderr.trim();
  };
