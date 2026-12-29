import { dirname, join } from 'node:path';

import { execa } from 'execa';

import { exists } from '../files';
import { gitDir } from '../git-dir';

export const INSIDE_VM = 'managed-inside-vm';

export const commonDir = async (workspace: string) => {
  await gitDir(workspace);

  const args = ['rev-parse', '--path-format=absolute', '--git-common-dir'];

  return (await execa('git', args, { cwd: workspace })).stdout.trim();
};

export const copyOf = async (workspace: string) => {
  const common = await commonDir(workspace);

  return (await exists(join(common, INSIDE_VM))) ? dirname(common) : undefined;
};
