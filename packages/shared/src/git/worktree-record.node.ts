import { access, constants, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { errorCode } from '../fs-errors';

export const worktreeRecord = async (worktree: string) => {
  const link = await readFile(join(worktree, '.git'), 'utf8').catch(() => '');
  const record = /^gitdir: (.+)$/m.exec(link)?.[1]?.trim();

  return record ? resolve(worktree, record) : undefined;
};

// oxlint-disable-next-line visor/comments -- devvm locks with macOS's immutable flag, which Node's stat leaves out
// The immutable flag refuses a write with EPERM, where file permissions refuse it with EACCES.
const immutable = (path: string) =>
  access(path, constants.W_OK).then(
    () => false,
    (error: unknown) => errorCode(error) === 'EPERM',
  );

export const lockedWorktreeRefusal = async (worktree: string) => {
  const record = await worktreeRecord(worktree);

  if (!record) return undefined;

  const locks = await Promise.all(
    [join(worktree, '.git'), join(record, 'commondir'), join(record, 'config.worktree')].map(
      immutable,
    ),
  );

  return locks.includes(true)
    ? "This worktree's Git files are locked, most likely by devvm's Git protection. Stop its VM, run `devvm git-protect off` in the VM's folder, then remove the worktree again."
    : undefined;
};
