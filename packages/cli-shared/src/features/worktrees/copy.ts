import { constants, copyFile, lstat, mkdir, readdir, stat, symlink } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

import { runCapture } from '@visor/cli-shared/process/shell';
import type { Result } from '@visor/cli-shared/result';
import { errorCode } from '@visor/shared/fs-errors';

const localEnvFilePattern = /^\.env(?:\..+)?\.local$/;
const specialEnvFiles = new Set(['.env', '.env.test']);
const ignoredDirectories = new Set(['.git', 'node_modules']);

const shouldCopyEnvFile = (fileName: string): boolean =>
  localEnvFilePattern.test(fileName) || specialEnvFiles.has(fileName);

type CollectOptions = {
  include: (fileName: string, relPath: string) => boolean;
  symlinks?: boolean;
};

const collectMatchingFiles = async (
  rootDir: string,
  options: CollectOptions,
  currentDir = rootDir,
): Promise<string[]> => {
  const entries = await readdir(currentDir, { withFileTypes: true });

  return (
    await Promise.all(
      entries.map(async (entry) => {
        const fullPath = join(currentDir, entry.name);

        if (entry.isDirectory()) {
          if (ignoredDirectories.has(entry.name)) return [] as string[];

          return collectMatchingFiles(rootDir, options, fullPath);
        }

        const relPath = relative(rootDir, fullPath);

        return (entry.isFile() || (options.symlinks && entry.isSymbolicLink())) &&
          options.include(entry.name, relPath)
          ? [relPath]
          : [];
      }),
    )
  ).flat();
};

const firstFailure = (results: Result[]): Result =>
  results.find((result) => !result.ok) ?? { ok: true, data: undefined };

const copyRelFile = async (srcRepo: string, dstDir: string, relPath: string): Promise<Result> => {
  const srcFile = join(srcRepo, relPath);
  const dstFile = join(dstDir, relPath);

  try {
    const srcStat = await stat(srcFile);

    if (!srcStat.isFile()) return { ok: true, data: undefined };

    await mkdir(dirname(dstFile), { recursive: true });
    // Never over what the branch already has there, nor through a link it tracks: either would put
    // the main checkout's secrets where the branch chose.
    await copyFile(srcFile, dstFile, constants.COPYFILE_EXCL);

    return { ok: true, data: undefined };
  } catch (error) {
    if (errorCode(error) === 'EEXIST') return { ok: true, data: undefined };

    return { ok: false, error: `Failed to copy ${relPath}` };
  }
};

const copyRelFiles = async (
  srcRepo: string,
  dstDir: string,
  relPaths: string[],
): Promise<Result> => {
  return firstFailure(
    await Promise.all(relPaths.map((relPath) => copyRelFile(srcRepo, dstDir, relPath))),
  );
};

const copyLocalEnvFiles = async (srcRepo: string, dstDir: string): Promise<Result> => {
  let envFiles: string[];

  try {
    envFiles = await collectMatchingFiles(srcRepo, { include: shouldCopyEnvFile });
  } catch {
    return { ok: false, error: 'Failed to scan local .env files' };
  }

  return copyRelFiles(srcRepo, dstDir, envFiles);
};

const getUntrackedFiles = async (srcRepo: string): Promise<Result<string[]>> => {
  const result = await runCapture('git', [
    '-C',
    srcRepo,
    'ls-files',
    '--others',
    '--exclude-standard',
    '-z',
  ]);

  if (result.exitCode !== 0) {
    return { ok: false, error: result.stderr || 'Failed to list untracked files' };
  }

  return { ok: true, data: result.stdout.split('\0').filter(Boolean) };
};

const copyUntrackedFiles = async (srcRepo: string, dstDir: string): Promise<Result> => {
  const untracked = await getUntrackedFiles(srcRepo);

  return untracked.ok ? copyRelFiles(srcRepo, dstDir, untracked.data) : untracked;
};

const symlinkFromRepo = async (
  srcRepo: string,
  dstDir: string,
  relPath: string,
): Promise<Result> => {
  const srcPath = join(srcRepo, relPath);

  try {
    await stat(srcPath);
  } catch {
    return { ok: true, data: undefined };
  }

  const dstPath = join(dstDir, relPath);

  // What the new checkout already has, like a tracked AGENTS.md or .vscode, stays the worktree's
  // own: a link over it would show as a change and send its edits to the main checkout.
  if (await lstat(dstPath).catch(() => undefined)) return { ok: true, data: undefined };

  try {
    await mkdir(dirname(dstPath), { recursive: true });
  } catch {
    return { ok: false, error: `Failed to create parent directory for ${relPath}` };
  }

  try {
    await symlink(srcPath, dstPath);
  } catch {
    return { ok: false, error: `Failed to symlink ${relPath}` };
  }

  return { ok: true, data: undefined };
};

const symlinkAgents = async (srcRepo: string, dstDir: string): Promise<Result> => {
  const rootAgents = await symlinkFromRepo(srcRepo, dstDir, 'AGENTS.md');

  if (!rootAgents.ok) return rootAgents;

  try {
    const agentsFiles = await collectMatchingFiles(srcRepo, {
      include: (fileName, relPath) => fileName === 'AGENTS.md' && relPath !== 'AGENTS.md',
      symlinks: true,
    });

    return firstFailure(
      await Promise.all(agentsFiles.map((relPath) => symlinkFromRepo(srcRepo, dstDir, relPath))),
    );
  } catch {
    return {
      ok: false,
      error: 'Failed to symlink subdirectory AGENTS.md files',
    };
  }
};

export const copySetupFiles = async (srcRepo: string, dstDir: string): Promise<Result> => {
  const agentsResult = await symlinkAgents(srcRepo, dstDir);

  if (!agentsResult.ok) return agentsResult;

  const optional = ['.claude', '.codex', '.pi', '.tasks', '.vscode', 'react-doctor.config.json'];

  const linked = firstFailure(
    await Promise.all(optional.map((relPath) => symlinkFromRepo(srcRepo, dstDir, relPath))),
  );

  if (!linked.ok) return linked;

  const envResult = await copyLocalEnvFiles(srcRepo, dstDir);

  if (!envResult.ok) return envResult;

  return copyUntrackedFiles(srcRepo, dstDir);
};
