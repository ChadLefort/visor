import { randomUUID } from 'node:crypto';
import { constants, realpathSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

import { errorCode, isMissing } from '@visor/shared/fs-errors';
import { ProjectFilePathSchema } from '@visor/shared/projects/project-files';
import { RequestError } from '@visor/shared/responses';

import { canonicalPath, pinDirectory } from '~/server/files/access';
import type { Handle } from '~/server/files/access';

import { MOST_BYTES } from './given-files';

export type CheckoutFile = { contents: Buffer; executable: boolean };

const LINKED = new Set(['ELOOP', 'ENOTDIR', 'EMLINK']);

const refusalOf = (error: unknown) => {
  const code = errorCode(error);

  if (code && LINKED.has(code)) return 'It’s a link, or it’s in a linked folder.';

  if (code === 'EACCES' || code === 'EPERM') return 'Visor can’t open it.';

  return code && code !== 'ENXIO' ? undefined : 'It isn’t a file Visor can copy.';
};

const refused = (error: unknown) => {
  if (error instanceof RequestError) return error;

  const reason = refusalOf(error);

  return reason ? new RequestError('invalid-request', reason) : error;
};

const modeOf = async (file: Handle) => {
  const { size, mode } = await file.stat();

  if (size > MOST_BYTES) throw new RequestError('invalid-request', 'It’s too large to copy.');

  return mode;
};

const readFrom = async (directory: Handle, name: string): Promise<CheckoutFile> => {
  using file = directory.open(name);
  const mode = await modeOf(file);

  return {
    contents: await file.bytes(MOST_BYTES),
    executable: (mode & constants.S_IXUSR) !== 0,
  };
};

const missingAs = async <T, M>(work: () => Promise<T>, missing: M) => {
  try {
    return await work();
  } catch (error) {
    if (isMissing(error)) return missing;

    throw refused(error);
  }
};

const parentOf = (root: string, path: string, create = false) =>
  pinDirectory(join(realpathSync(root), dirname(path)), create);

export const readFile = (root: string, path: string) =>
  missingAs(async () => {
    using directory = parentOf(root, path);

    return await readFrom(directory, basename(path));
  }, undefined);

// oxlint-disable-next-line visor/comments -- realpath answers for a link's target, wherever it is
const throughInnerLink = <T>(
  root: string,
  path: string,
  use: (directory: Handle, name: string) => Promise<T>,
) =>
  missingAs(async () => {
    const real = realpathSync(root);
    const target = relative(real, canonicalPath(join(real, path)));

    if (!ProjectFilePathSchema.safeParse(target).success) {
      throw new RequestError('invalid-request', 'It’s a link that leaves the project.');
    }

    using directory = parentOf(real, target);

    return await use(directory, basename(target));
  }, undefined);

export const readFileOrInnerLink = (root: string, path: string) =>
  throughInnerLink(root, path, readFrom);

export const isCopyable = (root: string, path: string) =>
  throughInnerLink(root, path, async (directory, name) => {
    using file = directory.open(name);

    await modeOf(file);

    return true;
  }).then(Boolean, () => false);

export const writeFile = async (
  root: string,
  path: string,
  { contents, executable }: CheckoutFile,
) => {
  try {
    using directory = parentOf(root, path, true);
    const name = basename(path);

    const mode = await missingAs(async () => {
      using file = directory.open(name);

      return (await file.stat()).mode & 0o777;
    }, undefined);

    const temporary = `.visor-${randomUUID()}`;

    try {
      using file = directory.open(temporary, 'wx');

      file.write(contents, mode ?? (executable ? 0o700 : 0o600));
      directory.move(temporary, directory, name, 'replace');
    } finally {
      directory.discard(temporary);
    }
  } catch (error) {
    throw refused(error);
  }
};

export const removeFile = (root: string, path: string) =>
  missingAs(async () => {
    using directory = parentOf(root, path);

    directory.open(basename(path)).close();
    directory.remove(basename(path));
  }, undefined);
