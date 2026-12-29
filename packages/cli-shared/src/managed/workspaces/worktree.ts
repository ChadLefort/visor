import { spawn } from 'node:child_process';
import { constants, copyFile, mkdir, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, normalize } from 'node:path';

import { runsOffHost } from '@visor/shared/chats/ticket';
import type { ManagedRequest } from '@visor/shared/cli/managed-protocol';
import { errorCode } from '@visor/shared/fs-errors';
import { findDefaultBranch } from '@visor/shared/git/default-branch';
import { WITHOUT_HOOKS } from '@visor/shared/git/project-hooks.node';
import { contains } from '@visor/shared/profile/paths.node';
import { execa } from 'execa';

import { exists } from '../files';
import { findGitDir } from '../git-dir';
import { ManagedError } from '../provider';
import type { ManagedProvider } from '../provider';
import { saveRouting, validateHost } from '../proxy/proxy';
import { installPackages } from './install';

const git = async (cwd: string, args: string[]) =>
  (await execa('git', args, { cwd })).stdout.trim();

const ask = async (cwd: string, args: readonly string[]) => {
  const { exitCode, stdout } = await execa('git', args, { cwd, reject: false });

  return exitCode === 0 ? stdout.trim() : undefined;
};

const branchExists = async (cwd: string, branch: string) =>
  (await ask(cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])) !== undefined;

export const defaultBranch = async (sourceRepo: string) => {
  const found = await findDefaultBranch((args) => ask(sourceRepo, args));

  if (found) {
    return (await branchExists(sourceRepo, found.name)) ? found.name : `origin/${found.name}`;
  }

  const current = await ask(sourceRepo, ['symbolic-ref', '--quiet', '--short', 'HEAD']);

  if (current) return current;

  throw new ManagedError("Visor can't tell which branch is the repository's default.");
};

const relative = (file: string) => {
  const path = normalize(file);

  if (isAbsolute(path) || path.startsWith('..')) {
    throw new ManagedError(`Setup files must stay inside the repository: ${file}`);
  }

  return path;
};

const copySetupFiles = async (sourceRepo: string, workspace: string, files: string[]) => {
  const copied: string[] = [];
  const inside = await realpath(workspace);

  for (const file of files) {
    const from = join(sourceRepo, file);
    const to = join(workspace, file);

    if (!(await exists(from))) continue;

    await mkdir(dirname(to), { recursive: true });

    if (!contains(inside, await realpath(dirname(to)))) continue;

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

const installOnHost = async (workspace: string, command: string, args: string[]) => {
  const output: string[] = [];
  const child = spawn(command, args, { cwd: workspace, stdio: ['ignore', 'pipe', 'pipe'] });

  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk: Buffer) => output.push(chunk.toString()));
  }

  const exitCode = await new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });

  return { output: output.join(''), exitCode };
};

const baseOf = async ({ base, sourceRepo }: ManagedRequest<'prepare'>) =>
  base ?? defaultBranch(sourceRepo);

const ensureWorktree = async (workspace: string, input: ManagedRequest<'prepare'>) => {
  const created = !(await exists(workspace));

  if (!(await findGitDir(input.sourceRepo))) {
    throw new ManagedError(`${input.sourceRepo} isn't a Git repository.`);
  }

  if (!created && !(await findGitDir(workspace))) {
    throw new ManagedError(`${workspace} already exists and isn't a Git worktree.`);
  }

  if (created) {
    if (!/^[\w.-]+$/.test(input.name)) {
      throw new ManagedError('Worktree names use letters, numbers, dots, dashes and underscores.');
    }

    await mkdir(input.root, { recursive: true });

    const args = (await branchExists(input.sourceRepo, input.branch))
      ? [workspace, input.branch]
      : ['--no-track', '-b', input.branch, workspace, await baseOf(input)];

    // oxlint-disable-next-line visor/comments -- pnpm 11 installs packages before it runs a script
    // A repo's checkout hooks run on the host, where one like `pnpm run clean` becomes a full host
    // install under pnpm 11. A VM worktree sets itself up inside the VM instead.
    const hooks = runsOffHost(input.mode) ? WITHOUT_HOOKS : [];

    await git(input.sourceRepo, [...hooks, 'worktree', 'add', ...args]);
  } else if ((await git(workspace, ['rev-parse', '--abbrev-ref', 'HEAD'])) !== input.branch) {
    throw new ManagedError(`${workspace} already exists on a different branch.`);
  }

  return created;
};

export const prepare = async (provider: ManagedProvider, input: ManagedRequest<'prepare'>) => {
  validateHost(input.host);

  const setupFiles = [
    ...new Set(
      [
        ...input.setupFiles,
        ...(input.mode === 'vm' && provider.vm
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
    !runsOffHost(input.mode) && (created || !(await exists(join(workspace, 'node_modules'))))
      ? await installPackages(workspace, (command, args) => installOnHost(workspace, command, args))
      : undefined;

  const baseCommit = input.clone
    ? undefined
    : await git(workspace, ['merge-base', 'HEAD', await baseOf(input)]);

  return {
    workspace,
    branch: input.branch,
    ...(baseCommit ? { baseCommit } : {}),
    created,
    copied,
    ...(installed ? { installed } : {}),
  };
};
