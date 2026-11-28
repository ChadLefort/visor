import { constants, copyFile, lstat, mkdir, readdir, stat } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

import type { Result } from '@visor/cli-shared/types/result';
import { runCapture } from '@visor/cli-shared/utils/shell';

const localEnvFilePattern = /^\.env(?:\..+)?\.local$/;
const specialEnvFiles = new Set(['.env', '.env.test']);
const ignoredDirectories = new Set(['.git', 'node_modules']);

const shouldCopyEnvFile = (fileName: string): boolean =>
  localEnvFilePattern.test(fileName) || specialEnvFiles.has(fileName);

type FileCollector = (rootDir: string, currentDir: string) => Promise<string[]>;

const collectMatchingFiles = async (
  rootDir: string,
  currentDir: string,
  collector: FileCollector,
  shouldIncludeFile: (fileName: string, relPath: string) => boolean,
  includeSymlinks = false,
): Promise<string[]> => {
  const entries = await readdir(currentDir, { withFileTypes: true });

  return (
    await Promise.all(
      entries.map(async (entry) => {
        const fullPath = join(currentDir, entry.name);

        if (entry.isDirectory()) {
          if (ignoredDirectories.has(entry.name)) return [] as string[];

          return collector(rootDir, fullPath);
        }

        const relPath = relative(rootDir, fullPath);

        return (entry.isFile() || (includeSymlinks && entry.isSymbolicLink())) &&
          shouldIncludeFile(entry.name, relPath)
          ? [relPath]
          : [];
      }),
    )
  ).flat();
};

const collectLocalEnvFiles: FileCollector = (rootDir, currentDir) =>
  collectMatchingFiles(rootDir, currentDir, collectLocalEnvFiles, shouldCopyEnvFile);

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
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST')
      return { ok: true, data: undefined };

    return { ok: false, error: `Failed to copy ${relPath}` };
  }
};

const copyRelFiles = async (
  srcRepo: string,
  dstDir: string,
  relPaths: string[],
): Promise<Result> => {
  const results = await Promise.all(
    relPaths.map((relPath) => copyRelFile(srcRepo, dstDir, relPath)),
  );

  return results.find((result) => !result.ok) ?? { ok: true, data: undefined };
};

const copyLocalEnvFiles = async (srcRepo: string, dstDir: string): Promise<Result> => {
  let envFiles: string[];

  try {
    envFiles = await collectLocalEnvFiles(srcRepo, srcRepo);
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

const collectAgentsMdFiles: FileCollector = (rootDir, currentDir) =>
  collectMatchingFiles(
    rootDir,
    currentDir,
    collectAgentsMdFiles,
    (fileName, relPath) => fileName === 'AGENTS.md' && relPath !== 'AGENTS.md',
    true,
  );

const symlinkFromRepo = async (
  srcRepo: string,
  dstDir: string,
  relPath: string,
): Promise<Result> => {
  const srcPath = join(srcRepo, relPath);

  try {
    await stat(srcPath);
  } catch {
    // An optional setup file may be absent from this repository.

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

  const result = await runCapture('ln', ['-sn', srcPath, dstPath]);

  if (result.exitCode !== 0) {
    return { ok: false, error: `Failed to symlink ${relPath}` };
  }

  return { ok: true, data: undefined };
};

const symlinkAgents = async (srcRepo: string, dstDir: string): Promise<Result> => {
  const rootAgents = await symlinkFromRepo(srcRepo, dstDir, 'AGENTS.md');

  if (!rootAgents.ok) return rootAgents;

  try {
    const agentsFiles = await collectAgentsMdFiles(srcRepo, srcRepo);

    const results = await Promise.all(
      agentsFiles.map((relPath) => symlinkFromRepo(srcRepo, dstDir, relPath)),
    );

    const failure = results.find((item) => !item.ok);

    if (failure && !failure.ok) return failure;
  } catch {
    return {
      ok: false,
      error: 'Failed to symlink subdirectory AGENTS.md files',
    };
  }

  return { ok: true, data: undefined };
};

/**
 * Link shared setup from the main repo and copy worktree-local env files.
 */
export const copySetupFiles = async (srcRepo: string, dstDir: string): Promise<Result> => {
  const agentsResult = await symlinkAgents(srcRepo, dstDir);

  if (!agentsResult.ok) return agentsResult;

  const optionalDirs = ['.claude', '.codex', '.pi', '.tasks', '.vscode'];
  const optionalFiles = ['react-doctor.config.json'];

  const results = await Promise.all([
    ...optionalDirs.map((dir) => symlinkFromRepo(srcRepo, dstDir, dir)),
    ...optionalFiles.map((file) => symlinkFromRepo(srcRepo, dstDir, file)),
  ]);

  const failure = results.find((result) => !result.ok);

  if (failure && !failure.ok) return failure;

  const envResult = await copyLocalEnvFiles(srcRepo, dstDir);

  if (!envResult.ok) return envResult;

  return copyUntrackedFiles(srcRepo, dstDir);
};
