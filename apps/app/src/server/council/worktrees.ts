// Each worker of a council that makes changes edits a worktree of its own, a copy of the
// conversation's work with its uncommitted changes, and its changes are measured from there.
import { constants, copyFile, cp, mkdir, rm, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, normalize } from 'node:path';

import { getLogger } from '@logtape/logtape';
import type { CouncilMember } from '@visor/shared/council';

import { capture } from '@/server/processes/capture';
import { captureGit } from '@/server/processes/git';
import { installPushHook } from '@/server/workspaces/push-hook';

const logger = getLogger(['visor', 'council', 'worktrees']);

const GIT_TIMEOUT = 120_000;

// A fresh install can take a while on a large project.
const INSTALL_TIMEOUT = 20 * 60_000;

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

const firstLine = (text: string) =>
  text
    .split('\n')
    .map((line) => line.replace(/^(?:error|fatal): /, '').trim())
    .find(Boolean) ?? 'git failed.';

const git = async (args: readonly string[]) => {
  const result = await captureGit(args, { timeout: GIT_TIMEOUT });

  if (!result.ok) throw new Error(firstLine(result.stderr));

  return result.stdout;
};

/**
 * Where a worker's worktree goes: beside the project's other worktrees, named after its run. The
 * end of the run's id differs per run; a stage council's id starts the same every time.
 */
export const workerPath = (folder: string, primary: string, run: string, number: number) =>
  join(folder, `${basename(primary)}-council-${run.slice(-6)}-${number}`);

const DIFF = ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--binary'];

// The primary's uncommitted changes to tracked files, then its untracked files that aren't ignored.
const carryWork = async (primary: string, path: string, scratch: string) => {
  const patch = join(scratch, `${basename(path)}.base.patch`);

  await git(['-C', primary, ...DIFF, `--output=${patch}`, 'HEAD']);

  if ((await stat(patch)).size) await git(['-C', path, 'apply', '--index', patch]);

  await rm(patch, { force: true });

  const untracked = (await git(['-C', primary, 'ls-files', '--others', '--exclude-standard', '-z']))
    .split('\0')
    .filter(Boolean);

  for (const file of untracked) {
    await mkdir(dirname(join(path, file)), { recursive: true });
    await cp(join(primary, file), join(path, file), { verbatimSymlinks: true, force: true });
  }
};

const inside = (file: string) => {
  const path = normalize(file);

  return !isAbsolute(path) && !path.startsWith('..');
};

// The project's local setup files, like .env, that a worktree doesn't come with. Never overwrites.
const copySetupFiles = async (from: string, to: string, files: readonly string[]) => {
  for (const file of files.filter(inside)) {
    if (!(await exists(join(from, file)))) continue;

    await mkdir(dirname(join(to, file)), { recursive: true });
    await copyFile(join(from, file), join(to, file), constants.COPYFILE_EXCL).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') throw error;
      },
    );
  }
};

const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null'];

export type WorkerWorktree = {
  primary: string;
  path: string;
  /** The project's checkout, which holds the setup files. */
  setupFrom: string;
  setupFiles: readonly string[];
  /** A folder for the files made along the way. */
  scratch: string;
  /** The profile folder of the owner's push passes, for the worktree's hook. */
  passes: string;
};

/**
 * Makes a worker's worktree from the primary's HEAD and its uncommitted work, commits that state
 * there as the base its changes are measured from, and gives that commit. Nothing is pushed, and
 * the worktree stays detached.
 */
export const createWorkerWorktree = async (worktree: WorkerWorktree) => {
  const { primary, path } = worktree;

  // A worktree left by an earlier try, like one a restart cut short, starts again.
  await removeWorktree(primary, path);
  await mkdir(dirname(path), { recursive: true });
  await mkdir(worktree.scratch, { recursive: true });
  await git(['-C', primary, ...NO_HOOKS, 'worktree', 'add', '--detach', path, 'HEAD']);
  await carryWork(primary, path, worktree.scratch);
  await copySetupFiles(worktree.setupFrom, path, worktree.setupFiles);
  await git(['-C', path, 'add', '-A']);
  await git([
    '-C',
    path,
    ...NO_HOOKS,
    '-c',
    'commit.gpgsign=false',
    'commit',
    '--no-verify',
    '--allow-empty',
    '--quiet',
    '-m',
    'council base',
  ]);
  await installPushHook(path, worktree.passes);

  return (await git(['-C', path, 'rev-parse', 'HEAD'])).trim();
};

// Ported from the CLI's worktree preparation: the first lockfile found picks the installer.
const INSTALLERS = [
  ['bun.lock', 'bun', ['install', '--frozen-lockfile']],
  ['bun.lockb', 'bun', ['install', '--frozen-lockfile']],
  ['pnpm-lock.yaml', 'pnpm', ['install', '--frozen-lockfile']],
  ['yarn.lock', 'yarn', ['install', '--frozen-lockfile']],
  ['package-lock.json', 'npm', ['ci']],
] as const;

/**
 * Installs a worktree's dependencies from its lockfile, and says whether that worked. An installer
 * that's missing, or a council stopped meanwhile, fails it.
 */
export const installDependencies = async (path: string, signal?: AbortSignal) => {
  for (const [lockfile, command, args] of INSTALLERS) {
    if (!(await exists(join(path, lockfile)))) continue;

    const result = await capture([command, ...args], {
      cwd: path,
      timeout: INSTALL_TIMEOUT,
      ...(signal ? { signal } : {}),
    }).catch(() => undefined);

    return result?.ok === true;
  }

  return true;
};

const count = (text: string, word: RegExp) => Number(word.exec(text)?.[1] ?? 0);

/**
 * A worker's changes since its base: saved to `patch` whole, with the lines added and removed
 * and the files touched.
 */
export const measureWorker = async (
  path: string,
  base: string,
  patch: string,
): Promise<NonNullable<CouncilMember['diff']>> => {
  await mkdir(dirname(patch), { recursive: true });
  await git(['-C', path, 'add', '-A']);
  await git(['-C', path, ...DIFF, '--cached', `--output=${patch}`, base]);

  const summary = await git(['-C', path, 'diff', '--cached', '--shortstat', base]);

  return {
    added: count(summary, /(\d+) insertion/),
    removed: count(summary, /(\d+) deletion/),
    files: count(summary, /(\d+) files? changed/),
  };
};

/**
 * Lands a worker's saved changes in the primary's worktree, uncommitted, or says why they don't
 * apply. A patch that doesn't apply changes nothing.
 */
export const applyPatch = async (primary: string, patch: string) => {
  const result = await captureGit(['-C', primary, 'apply', '--whitespace=nowarn', patch], {
    timeout: GIT_TIMEOUT,
  });

  return result.ok ? undefined : firstLine(result.stderr);
};

const removeWorktree = async (primary: string, path: string) => {
  if (await exists(path)) await git(['-C', primary, 'worktree', 'remove', '--force', path]);

  await git(['-C', primary, 'worktree', 'prune']);
};

type RunFiles = {
  primary?: string;
  patches?: string;
  members: readonly { worktree?: string }[];
};

/** Removes a run's worker worktrees and saved changes; never the primary's own worktree. */
export const removeRunWorktrees = async ({ primary, patches, members }: RunFiles) => {
  if (!primary) return;

  for (const { worktree } of members) {
    if (!worktree || worktree === primary) continue;

    await removeWorktree(primary, worktree).catch((error: unknown) =>
      logger.warning("A council worker's worktree could not be removed: {error}", {
        error: (error as Error).message,
      }),
    );
  }

  if (patches) await rm(patches, { recursive: true, force: true });
};

const removed = new Set<string>();

/**
 * Removes the worktrees of a run that ended without its coordinator cleaning up, as one that
 * faulted does, once in this process and in the background: it's found while reading.
 */
export const removeOnce = (run: RunFiles & { id: string }) => {
  if (removed.has(run.id)) return;

  removed.add(run.id);

  const files = {
    ...(run.primary ? { primary: run.primary } : {}),
    ...(run.patches ? { patches: run.patches } : {}),
    members: run.members.map(({ worktree }) => (worktree ? { worktree } : {})),
  };

  void removeRunWorktrees(files).catch((error: unknown) =>
    logger.warning("A failed council's worktrees could not be removed: {error}", {
      error: (error as Error).message,
    }),
  );
};
