import { lstat, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, normalize, relative, sep } from 'node:path';

import { errorCode, isMissing } from '@visor/shared/fs-errors';
import { WorkflowControlError } from '@visor/shared/responses';

import { canonicalPath, pinDirectory } from '~/server/files/access';
import { safeEnvironment } from '~/server/processes/environment';
import { gitCommand } from '~/server/processes/git';

const invalid = (message: string) => new WorkflowControlError('invalid-request', message);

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

const inRepository = async (root: string): Promise<boolean> => {
  try {
    await lstat(join(root, '.git'));

    return true;
  } catch (error) {
    if (!isMissing(error)) throw error;

    const parent = dirname(root);

    return parent !== root && inRepository(parent);
  }
};

export const refuseIgnored = async (root: string, paths: readonly string[]) => {
  if (!paths.length || !(await inRepository(root))) return [];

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

  return output.split('\0').filter(Boolean);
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

  if (!isCodePath(resolved)) throw invalid('Choose a file inside this directory.');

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
