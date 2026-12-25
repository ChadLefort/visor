import { findDefaultBranch } from '@visor/shared/git/default-branch';

import { captureGit } from '~/server/processes/git';

export const PUSH_HOOKS = 'visor-hooks';

export const defaultBranch = (repository: string) =>
  findDefaultBranch(async (args) => {
    const { code, stdout } = await captureGit(['-C', repository, ...args], { timeout: 10_000 });

    return code === 0 ? stdout : undefined;
  });
