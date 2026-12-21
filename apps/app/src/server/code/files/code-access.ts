import { lstat, readFile, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path';

import { errorCode, isMissing } from '@visor/shared/fs-errors';
import { RequestError } from '@visor/shared/responses';
import { LRUCache } from 'lru-cache';

import { canonicalPath, pinDirectory } from '~/server/files/access';
import { safeEnvironment } from '~/server/processes/environment';
import { gitCommand } from '~/server/processes/git';

const invalid = (message: string) => new RequestError('invalid-request', message);

export const isCodePath = (path: unknown): path is string =>
  typeof path === 'string' &&
  path.length > 0 &&
  path.length <= 4096 &&
  !path.includes('\0') &&
  !isAbsolute(path) &&
  normalize(path) === path &&
  path !== '..' &&
  !path.startsWith(`..${sep}`) &&
  !path.split(sep).some((part) => part.toLowerCase() === '.git');

const LINKS_OUT = 'This links outside the directory, so the Code view doesn’t show it.';

export type GitLocations = { repoRoot: string; gitDir: string; commonDir: string };

const statStamp = async (path: string) => {
  try {
    const info = await stat(path, { bigint: true });

    return `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
  } catch (error) {
    if (isMissing(error) || errorCode(error) === 'ENOTDIR') return '-';

    return undefined;
  }
};

export const findGitLocations = async (root: string): Promise<GitLocations | undefined> => {
  let current = root;

  for (;;) {
    const dotGit = join(current, '.git');

    try {
      const info = await lstat(dotGit);

      if (info.isDirectory()) return { repoRoot: current, gitDir: dotGit, commonDir: dotGit };

      if (info.isFile()) {
        const match = /^gitdir:\s*(.+)$/m.exec(await readFile(dotGit, 'utf8'));

        if (!match) return { repoRoot: current, gitDir: dotGit, commonDir: dotGit };

        const gitDir = resolve(current, match[1].trim());

        const common = await readFile(join(gitDir, 'commondir'), 'utf8')
          .then((text) => resolve(gitDir, text.trim()))
          .catch(() => gitDir);

        return { repoRoot: current, gitDir, commonDir: common };
      }

      return undefined;
    } catch (error) {
      if (!isMissing(error)) throw error;

      const parent = dirname(current);

      if (parent === current) return undefined;

      current = parent;
    }
  }
};

const EXCLUDES_FILE = /^\s*excludesfile\s*=\s*(.+?)\s*$/im;

const customExcludesPath = async (configPath: string) => {
  const text = await readFile(configPath, 'utf8').catch(() => '');
  const found = EXCLUDES_FILE.exec(text)?.[1]?.replaceAll(/^["']|["']$/g, '');

  if (!found) return undefined;

  return found.startsWith('~/') ? join(homedir(), found.slice(2)) : found;
};

const ancestorDirectories = (repoRoot: string, targetDir: string) => {
  const dirs: string[] = [];
  let current = targetDir;

  for (;;) {
    dirs.push(current);

    if (current === repoRoot) break;

    const parent = dirname(current);

    if (parent === current) break;

    current = parent;
  }

  return dirs;
};

const notIgnoredCache = new LRUCache<string, string>({ max: 4096 });

const ignoreStamp = async (locations: GitLocations, root: string, path: string) => {
  const clean = path.endsWith('/') ? path.slice(0, -1) : path;
  const targetDir = dirname(join(root, clean));
  const home = homedir();
  const xdg = process.env.XDG_CONFIG_HOME || join(home, '.config');

  const files = [
    ...ancestorDirectories(locations.repoRoot, targetDir).map((dir) => join(dir, '.gitignore')),
    join(locations.commonDir, 'info', 'exclude'),
    join(locations.commonDir, 'config'),
    ...(locations.gitDir !== locations.commonDir ? [join(locations.gitDir, 'config')] : []),
    join(xdg, 'git', 'ignore'),
    join(home, '.gitconfig'),
  ];

  const [stamps, repoCustom, globalCustom] = await Promise.all([
    Promise.all(files.map(statStamp)),
    customExcludesPath(join(locations.commonDir, 'config')),
    customExcludesPath(join(home, '.gitconfig')),
  ]);

  if (stamps.some((stamp) => stamp === undefined)) return undefined;

  const extras = [repoCustom, globalCustom].filter((item): item is string => Boolean(item));

  if (!extras.length) return stamps.join('|');

  const extraStamps = await Promise.all(extras.map(statStamp));

  if (extraStamps.some((stamp) => stamp === undefined)) return undefined;

  return [...stamps, ...extraStamps].join('|');
};

export const refuseIgnored = async (root: string, paths: readonly string[]) => {
  if (!paths.length) return [];

  const locations = await findGitLocations(root);

  if (!locations) return [];

  const single = paths.length === 1 ? paths[0] : undefined;
  const cacheKey = single ? `${root}\0${single}` : undefined;
  const stamp = single ? await ignoreStamp(locations, root, single) : undefined;

  if (cacheKey && stamp && notIgnoredCache.get(cacheKey) === stamp) return [];

  // Bun's own types in and out, not Response, which a component test's DOM replaces.
  const check = Bun.spawn(gitCommand(['check-ignore', '-z', '--stdin']), {
    cwd: root,
    env: safeEnvironment(),
    stdin: Buffer.from(paths.map((path) => `${path}\0`).join('')),
    stdout: 'pipe',
    stderr: 'ignore',
  });

  const [status, output] = await Promise.all([
    check.exited,
    // oxlint-disable-next-line typescript/no-deprecated -- the DOM types hide Bun's ReadableStream.text(), and component tests swap in happy-dom's Response
    Bun.readableStreamToText(check.stdout),
  ]);

  if (status !== 0 && status !== 1) throw new Error('Git could not check ignored paths.');

  const ignored = output.split('\0').filter(Boolean);

  if (cacheKey && stamp) {
    if (ignored.length) notIgnoredCache.delete(cacheKey);
    else notIgnoredCache.set(cacheKey, stamp);
  }

  return ignored;
};

// oxlint-disable-next-line visor/comments -- the file index reads .gitignore files but not Git's excludes files
/**
 * Everything Git ignores under the root, with ignored directories as one entry ending in `/`. The
 * file index reads .gitignore files but not Git's excludes files, so its listing goes through this.
 */
export const ignoredPaths = async (root: string): Promise<Set<string>> => {
  if (!(await findGitLocations(root))) return new Set();

  const list = Bun.spawn(
    gitCommand(['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory']),
    { cwd: root, env: safeEnvironment(), stdout: 'pipe', stderr: 'ignore' },
  );

  const [status, output] = await Promise.all([
    list.exited,
    // oxlint-disable-next-line typescript/no-deprecated -- the DOM types hide Bun's ReadableStream.text(), and component tests swap in happy-dom's Response
    Bun.readableStreamToText(list.stdout),
  ]);

  if (status !== 0) throw new Error('Git could not list ignored paths.');

  return new Set(output.split('\0').filter(Boolean));
};

export const isIgnoredIn = (ignored: ReadonlySet<string>, path: string) => {
  if (ignored.has(path)) return true;

  for (let slash = path.indexOf('/'); slash !== -1; slash = path.indexOf('/', slash + 1)) {
    if (ignored.has(path.slice(0, slash + 1))) return true;
  }

  return false;
};

export const codeEntry = async (
  directory: string,
  path: string,
  access: 'entry' | 'read' | 'file' | 'folder' = 'entry',
) => {
  if (!isCodePath(path) || path.endsWith(sep)) {
    throw invalid('Choose a file inside this directory.');
  }

  const root = await realpath(directory);

  const absolute = join(root, path);

  const target =
    access === 'read'
      ? canonicalPath(absolute)
      : join(canonicalPath(dirname(absolute)), basename(absolute));

  const resolved = relative(root, target);

  if (!isCodePath(resolved)) throw invalid(LINKS_OUT);

  if ((await refuseIgnored(root, [access === 'folder' ? `${resolved}/` : resolved])).length) {
    throw invalid('Git ignores that path, so the Code view wouldn’t show it.');
  }

  try {
    return {
      directory: pinDirectory(dirname(target), access === 'file' || access === 'folder'),
      name: basename(target),
    };
  } catch (error) {
    if (['ELOOP', 'ENOTDIR'].includes(errorCode(error) ?? '')) {
      throw invalid('Choose a file inside this directory.');
    }

    throw error;
  }
};

export const openCodeFile = async (
  root: string,
  path: string,
  access: 'read' | 'write' | 'image' = 'read',
) => {
  const { directory: parent, name } = await codeEntry(
    root,
    path,
    access === 'read' ? 'read' : 'entry',
  );

  using directory = parent;

  try {
    return directory.open(name, access === 'write' ? 'r+' : 'r');
  } catch (error) {
    const code = errorCode(error);

    if (code === 'ELOOP') {
      throw invalid('This is a link to another file, so open that file instead.');
    }

    if (access === 'write' && (code === 'EACCES' || code === 'EPERM')) {
      throw invalid('This file is read-only.');
    }

    throw error;
  }
};
