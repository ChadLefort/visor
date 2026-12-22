import { access, constants } from 'node:fs/promises';
import { homedir } from 'node:os';

export const requireSandbox = async () => {
  const open = await access(homedir(), constants.W_OK).then(
    () => true,
    () => false,
  );

  if (open) throw new Error('Start evals with `bun run evals`, which confines them first.');
};
