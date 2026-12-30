import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { errorMessage } from '@visor/cli-shared/error-message';
import { exists } from '@visor/cli-shared/managed/files';
import { getInstallCommand } from '@visor/cli-shared/managed/plan';
import { saveRouting } from '@visor/cli-shared/managed/proxy/proxy';
import { ensureWorktree } from '@visor/cli-shared/managed/workspaces/worktree';
import { runCapture } from '@visor/cli-shared/process/shell';
import type { ExecResult } from '@visor/cli-shared/process/shell';
import type { Result } from '@visor/cli-shared/result';
import { runsOffHost } from '@visor/shared/chats/ticket';
import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';
import { parseWorktreeList } from '@visor/shared/git/worktree-list';
import { lockedWorktreeRefusal } from '@visor/shared/git/worktree-record.node';
import { ExecaError } from 'execa';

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

// Only a merged branch: Git refuses the rest, and what they hold is kept.
export const deleteBranch = async (repo: string, branch: string): Promise<Result> =>
  toResult(
    await runCapture('git', ['-C', repo, 'branch', '-d', branch]),
    'Failed to delete branch',
  );

export const uncommittedFiles = async (path: string): Promise<number> => {
  const result = await runCapture('git', ['-C', path, 'status', '--porcelain']);

  if (result.exitCode !== 0) {
    throw new Error(result.stderr.trim() || "Git couldn't list its changes.");
  }

  return splitLines(result.stdout).length;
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

const hasPackageJson = (target: string) => existsSync(join(target, 'package.json'));

const getPartialCreateFailure = (error: string, targetPath: string) => ({
  success: false as const,
  error: `${error}. Worktree remains at ${targetPath}`,
  targetPath,
});

const gitFailure = (error: unknown) =>
  (error instanceof ExecaError && String(error.stderr).trim()) || errorMessage(error);

type WorktreeCreateOptions = {
  repo: string;
  worktreesRoot: string;
  name: string;
  selectedRef: string;
  scope: 'local' | 'origin';
  runtime?: WorkspaceRuntime;
  postInstall?: (target: string) => Promise<Result>;
};

export const executeWorktreeCreate = async (
  options: WorktreeCreateOptions,
): Promise<{ success: boolean; error?: string; targetPath?: string; host?: string }> => {
  const { repo, worktreesRoot, name, selectedRef, scope, runtime } = options;

  if (name.includes('/')) return { success: false, error: "Worktree name cannot contain '/'" };

  const target = join(worktreesRoot, name);

  if (await exists(target)) {
    return { success: false, error: `Target path already exists: ${target}` };
  }

  try {
    await ensureWorktree(target, {
      sourceRepo: repo,
      root: worktreesRoot,
      branch: name,
      base: scope === 'origin' ? `origin/${selectedRef}` : selectedRef,
      mode: runtime,
    });
  } catch (error) {
    return { success: false, error: gitFailure(error) };
  }

  return runsOffHost(runtime)
    ? { success: true, targetPath: target }
    : setupCreatedWorktree(target, options);
};

const setupCreatedWorktree = async (
  target: string,
  { repo, postInstall }: WorktreeCreateOptions,
) => {
  const copyResult = await copySetupFiles(repo, target);

  if (!copyResult.ok) {
    return getPartialCreateFailure(copyResult.error || 'Failed to copy setup files', target);
  }

  const routing = await saveRouting(target).catch((error: unknown) => errorMessage(error));

  if (typeof routing === 'string') {
    return getPartialCreateFailure(`Couldn't name the worktree: ${routing}`, target);
  }

  if (hasPackageJson(target)) {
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
