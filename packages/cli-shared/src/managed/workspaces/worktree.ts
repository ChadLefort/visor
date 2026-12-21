import { spawn } from 'node:child_process';
import { constants, copyFile, mkdir } from 'node:fs/promises';
import { dirname, isAbsolute, join, normalize } from 'node:path';

import type { ManagedRequest } from '@visor/shared/cli/managed-protocol';
import { errorCode } from '@visor/shared/fs-errors';
import { execa } from 'execa';

import { exists } from '../files';
import { findGitDir } from '../git-dir';
import { getInstallCommand, getPackageManagerLockfile } from '../plan';
import { ManagedError } from '../provider';
import type { ManagedProvider } from '../provider';
import { saveRouting, validateHost } from '../proxy/proxy';

const git = async (cwd: string, args: string[]) =>
  (await execa('git', args, { cwd })).stdout.trim();

const refExists = (cwd: string, ref: string) =>
  execa('git', ['rev-parse', '--verify', '--quiet', ref], { cwd, reject: false }).then(
    (result) => result.exitCode === 0,
  );

const defaultBranch = async (sourceRepo: string) => {
  for (const branch of ['main', 'master']) {
    if (await refExists(sourceRepo, `refs/heads/${branch}`)) return branch;
  }

  throw new ManagedError('The repository has no local main or master branch.');
};

const relative = (file: string) => {
  const path = normalize(file);

  if (isAbsolute(path) || path.startsWith('..')) {
    throw new ManagedError(`Setup files must stay inside the repository: ${file}`);
  }

  return path;
};

// Untracked local files like .env don't come with a worktree, so copy the ones that exist. Never overwrite.
const copySetupFiles = async (sourceRepo: string, workspace: string, files: string[]) => {
  const copied: string[] = [];

  for (const file of files) {
    const from = join(sourceRepo, file);
    const to = join(workspace, file);

    if (!(await exists(from))) continue;

    await mkdir(dirname(to), { recursive: true });

    // Exclusive, so a link the branch tracks there, even one to nothing, is left alone too.
    const taken = await copyFile(from, to, constants.COPYFILE_EXCL).then(
      () => false,
      (error: unknown) => {
        if (errorCode(error) === 'EEXIST') return true;

        throw error;
      },
    );

    if (!taken) copied.push(file);
  }

  return copied;
};

const install = async (workspace: string) => {
  if (!(await exists(join(workspace, 'package.json')))) return undefined;

  // oxlint-disable-next-line visor/comments -- a git worktree checks out the whole repository
  // The worktree is the repository root, so a lockfile found in a parent directory isn't its own.
  const lockfile = getPackageManagerLockfile(workspace);

  if (!lockfile || lockfile.startsWith('..')) return undefined;

  const { command, args } = getInstallCommand(workspace, { frozen: true });
  const output: string[] = [];
  const child = spawn(command, args, { cwd: workspace, stdio: ['ignore', 'pipe', 'pipe'] });

  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk: Buffer) => output.push(chunk.toString()));
  }

  const code = await new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });

  if (code !== 0) {
    throw new ManagedError(`${command} ${args.join(' ')} failed:\n${output.join('').slice(-2000)}`);
  }

  return `${command} ${args.join(' ')}`;
};

const ensureWorktree = async (workspace: string, input: ManagedRequest<'prepare'>) => {
  const created = !(await exists(workspace));

  if (!(await findGitDir(input.sourceRepo))) {
    throw new ManagedError(`${input.sourceRepo} isn't a Git repository.`);
  }

  if (!created && !(await findGitDir(workspace))) {
    throw new ManagedError(`${workspace} already exists and isn't a Git worktree.`);
  }

  if (created) {
    await mkdir(input.root, { recursive: true });

    const args = (await refExists(input.sourceRepo, `refs/heads/${input.branch}`))
      ? [workspace, input.branch]
      : ['-b', input.branch, workspace, await defaultBranch(input.sourceRepo)];

    // A repo's checkout hooks run on the host, where one like `pnpm run clean` becomes a full host
    // install under pnpm 11. A container worktree sets itself up inside the container instead.
    const hooks = input.mode === 'host' || !input.mode ? [] : ['-c', 'core.hooksPath=/dev/null'];

    await git(input.sourceRepo, [...hooks, 'worktree', 'add', ...args]);
  } else if ((await git(workspace, ['rev-parse', '--abbrev-ref', 'HEAD'])) !== input.branch) {
    throw new ManagedError(`${workspace} already exists on a different branch.`);
  }

  return created;
};

export const prepare = async (provider: ManagedProvider, input: ManagedRequest<'prepare'>) => {
  validateHost(input.host);

  if (!/^[\w.-]+$/.test(input.name)) {
    throw new ManagedError('Worktree names use letters, numbers, dots, dashes and underscores.');
  }

  const setupFiles = [
    ...new Set(
      [
        ...input.setupFiles,
        ...(input.mode === 'container'
          ? []
          : provider.services.flatMap((service) => service.setupFiles)),
      ].map(relative),
    ),
  ];

  const workspace = join(input.root, input.name);
  const created = await ensureWorktree(workspace, input);

  await saveRouting(workspace, input.host, input.sourceRepo);

  const copied = await copySetupFiles(input.sourceRepo, workspace, setupFiles);

  const installed =
    (input.mode === 'host' || !input.mode) &&
    (created || !(await exists(join(workspace, 'node_modules'))))
      ? await install(workspace)
      : undefined;

  const baseCommit = await git(workspace, [
    'merge-base',
    'HEAD',
    await defaultBranch(input.sourceRepo),
  ]);

  return {
    workspace,
    branch: input.branch,
    baseCommit,
    created,
    copied,
    ...(installed ? { installed } : {}),
  };
};
