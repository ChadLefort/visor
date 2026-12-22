import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { lstat, mkdir, readdir, rmdir, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { errorMessage } from '@visor/cli-shared/error-message';
import { getInstallCommand } from '@visor/cli-shared/managed/plan';
import { saveRouting } from '@visor/cli-shared/managed/proxy/proxy';
import { runCapture } from '@visor/cli-shared/process/shell';
import type { ExecResult } from '@visor/cli-shared/process/shell';
import type { Result } from '@visor/cli-shared/result';
import { parseWorktreeList } from '@visor/shared/git/worktree-list';
import { lockedWorktreeRefusal } from '@visor/shared/git/worktree-record.node';

import { copySetupFiles } from './copy';

export type WorktreeConfig = {
  repo: string;
  root: string;
};

export type Worktree = {
  name: string;
  path: string;
  branch: string;
};

const splitLines = (stdout: string) => stdout.split('\n').filter(Boolean).sort();

const parseRemoteRef = (ref: string) => ref.replace(/^origin\//, '');

const toResult = (result: ExecResult, error: string): Result => {
  if (result.exitCode !== 0) {
    return {
      ok: false,
      error: result.stderr || error,
    };
  }

  return { ok: true, data: undefined };
};

export const listRefs = async (repo: string, scope: 'local' | 'origin'): Promise<string[]> => {
  const refPath = scope === 'local' ? 'refs/heads' : 'refs/remotes/origin';

  const result = await runCapture('git', [
    '-C',
    repo,
    'for-each-ref',
    '--format=%(refname:short)',
    refPath,
  ]);

  if (result.exitCode !== 0) return [];

  const refs = splitLines(result.stdout);

  if (scope === 'local') return refs;

  return refs.map(parseRemoteRef).filter((ref) => ref !== 'HEAD');
};

export const listWorktrees = async (repo: string, worktreesRoot: string): Promise<Worktree[]> => {
  const result = await runCapture('git', ['-C', repo, 'worktree', 'list', '--porcelain']);

  if (result.exitCode !== 0) return [];

  return parseWorktreeList(result.stdout).flatMap(({ path, branch }) =>
    path.startsWith(`${worktreesRoot}/`)
      ? [{ name: path.slice(worktreesRoot.length + 1), path, branch: branch ?? '(detached)' }]
      : [],
  );
};

const validateWorktreeName = async (name: string): Promise<string | null> => {
  if (!name) return 'Worktree name cannot be empty';

  if (name.includes('/')) return "Worktree name cannot contain '/'";

  const result = await runCapture('git', ['check-ref-format', '--branch', name]);

  if (result.exitCode !== 0) return `Invalid git branch name: ${name}`;

  return null;
};

const branchExists = async (repo: string, name: string): Promise<boolean> => {
  const result = await runCapture('git', [
    '-C',
    repo,
    'show-ref',
    '--verify',
    '--quiet',
    `refs/heads/${name}`,
  ]);

  return result.exitCode === 0;
};

const verifyRef = async (repo: string, ref: string): Promise<boolean> => {
  const result = await runCapture('git', [
    '-C',
    repo,
    'rev-parse',
    '--verify',
    '--quiet',
    `${ref}^{commit}`,
  ]);

  return result.exitCode === 0;
};

const createWorktree = async (
  repo: string,
  target: string,
  name: string,
  baseRef?: string,
): Promise<Result> => {
  const gitArgs = [
    '-C',
    repo,
    '-c',
    'core.hooksPath=/dev/null',
    'worktree',
    'add',
    '--no-checkout',
  ];

  const addResult = baseRef
    ? await runCapture('git', [...gitArgs, '--no-track', '-b', name, target, baseRef])
    : await runCapture('git', [...gitArgs, target, name]);

  if (addResult.exitCode !== 0) {
    return toResult(addResult, `Failed to create worktree at ${target} from ${repo}`);
  }

  try {
    await mkdir(target, { recursive: true });
  } catch {
    return { ok: false, error: `Failed to ensure worktree directory exists: ${target}` };
  }

  const checkoutResult = await runCapture('git', ['-C', target, 'checkout', '-f']);

  return toResult(checkoutResult, `Failed to check out worktree at ${target}`);
};

export const removeWorktree = async (
  repo: string,
  path: string,
  force: boolean = false,
): Promise<Result> => {
  const refusal = await lockedWorktreeRefusal(path);

  if (refusal) return { ok: false, error: refusal };

  const args = ['-C', repo, 'worktree', 'remove'];

  if (force) args.push('--force');

  args.push(path);

  return toResult(await runCapture('git', args), 'Failed to remove worktree');
};

const createBranch = async (repo: string, name: string, startPoint?: string): Promise<Result> => {
  const args = ['-C', repo, 'branch'];

  if (startPoint) {
    args.push('--no-track', name, startPoint);
  } else {
    args.push(name);
  }

  return toResult(await runCapture('git', args), 'Failed to create branch');
};

export const ensureBranch = async (
  repo: string,
  name: string,
  baseRef: string,
): Promise<Result> => {
  const nameError = await validateWorktreeName(name);

  if (nameError) return { ok: false, error: nameError };

  if (await branchExists(repo, name)) return { ok: true, data: undefined };

  return createBranch(repo, name, baseRef);
};

// Only a merged branch: Git refuses the rest, and what they hold is kept.
export const deleteBranch = async (repo: string, branch: string): Promise<Result> =>
  toResult(
    await runCapture('git', ['-C', repo, 'branch', '-d', branch]),
    'Failed to delete branch',
  );

export const hasUncommittedChanges = async (path: string): Promise<boolean> => {
  const result = await runCapture('git', ['-C', path, 'status', '--porcelain']);

  return result.exitCode === 0 && result.stdout.trim().length > 0;
};

const roots = new Map<string, string>();

const gitRoot = () => {
  const cwd = process.cwd();
  const known = roots.get(cwd);

  if (known) return known;

  let root = cwd;

  try {
    root = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    // Outside a repository the folder itself stands in.
  }

  roots.set(cwd, root);

  return root;
};

export const getWorktreePaths = (config: { worktree?: WorktreeConfig }) => {
  const repo = config.worktree?.repo || gitRoot();

  return {
    repo,
    worktreesRoot: config.worktree?.root || join(dirname(repo), `${basename(repo)}.worktrees`),
  };
};

const pathExists = async (path: string): Promise<boolean> => {
  try {
    await lstat(path);

    return true;
  } catch {
    return false;
  }
};

const ensureWorktreeTargetReady = async (
  worktreesRoot: string,
  target: string,
): Promise<string | null> => {
  try {
    await mkdir(worktreesRoot, { recursive: true });
    await mkdir(dirname(target), { recursive: true });

    const rootStat = await stat(worktreesRoot);

    if (!rootStat.isDirectory()) return `Worktree root is not a directory: ${worktreesRoot}`;
  } catch {
    return `Failed to create worktree root: ${worktreesRoot}`;
  }

  if (await pathExists(target)) {
    try {
      const targetStat = await stat(target);
      const entries = targetStat.isDirectory() ? await readdir(target) : [];

      if (!targetStat.isDirectory() || entries.length > 0) {
        return `Target path already exists: ${target}`;
      }

      // git worktree add --no-checkout refuses even an empty existing target.
      await rmdir(target);
    } catch {
      return `Target path already exists and is not usable: ${target}`;
    }
  }

  return null;
};

const hasPackageJson = (target: string) => existsSync(join(target, 'package.json'));

const getPartialCreateFailure = (error: string, targetPath: string) => ({
  success: false as const,
  error: `${error}. Worktree remains at ${targetPath}`,
  targetPath,
});

type WorktreeCreateOptions = {
  repo: string;
  worktreesRoot: string;
  name: string;
  selectedRef: string;
  scope: 'local' | 'origin';
  onPhase?: (phase: 'validating' | 'creating' | 'copying' | 'installing') => void;
  postInstall?: (target: string) => Promise<Result>;
};

export const executeWorktreeCreate = async (
  options: WorktreeCreateOptions,
): Promise<{ success: boolean; error?: string; targetPath?: string; host?: string }> => {
  const { repo, worktreesRoot, name, selectedRef, scope, onPhase } = options;

  onPhase?.('validating');

  const nameError = await validateWorktreeName(name);

  if (nameError) return { success: false, error: nameError };

  const target = join(worktreesRoot, name);
  const targetError = await ensureWorktreeTargetReady(worktreesRoot, target);

  if (targetError) return { success: false, error: targetError };

  const baseRef = scope === 'origin' ? `origin/${selectedRef}` : selectedRef;
  const refValid = await verifyRef(repo, baseRef);

  if (!refValid) return { success: false, error: `Could not resolve ref: ${baseRef}` };

  onPhase?.('creating');

  const exists = await branchExists(repo, name);

  const createResult = exists
    ? await createWorktree(repo, target, name)
    : await createWorktree(repo, target, name, baseRef);

  if (!createResult.ok) {
    return { success: false, error: createResult.error || 'Failed to create worktree' };
  }

  return setupCreatedWorktree(target, options);
};

const setupCreatedWorktree = async (
  target: string,
  { repo, onPhase, postInstall }: WorktreeCreateOptions,
) => {
  onPhase?.('copying');

  const copyResult = await copySetupFiles(repo, target);

  if (!copyResult.ok) {
    return getPartialCreateFailure(copyResult.error || 'Failed to copy setup files', target);
  }

  const routing = await saveRouting(target).catch((error: unknown) => errorMessage(error));

  if (typeof routing === 'string') {
    return getPartialCreateFailure(`Couldn't name the worktree: ${routing}`, target);
  }

  if (hasPackageJson(target)) {
    onPhase?.('installing');

    const install = getInstallCommand(target);
    const installResult = await runCapture(install.command, install.args, { cwd: target });

    if (installResult.exitCode !== 0) {
      return getPartialCreateFailure(`${install.command} ${install.args.join(' ')} failed`, target);
    }

    if (postInstall) {
      const postInstallResult = await postInstall(target);

      if (!postInstallResult.ok) {
        return getPartialCreateFailure(postInstallResult.error, target);
      }
    }
  }

  return { success: true, targetPath: target, host: routing.host };
};
