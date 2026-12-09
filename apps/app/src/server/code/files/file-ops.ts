import { randomUUID } from 'node:crypto';
import { join, parse, sep } from 'node:path';

import type { CodeFile } from '@visor/shared/code/code';
import { errorCode, isMissing } from '@visor/shared/fs-errors';
import { RequestError } from '@visor/shared/responses';

import { restoreFromTrash, sendToTrash } from '~/server/trash/trash';

import { codeEntry } from './code-access';
import { oneAtATime, revisionOf } from './revision';

const invalid = (message: string) => new RequestError('invalid-request', message);

const PROBLEMS: Record<string, string> = {
  EEXIST: 'Something with that name is already there.',
  ENOTEMPTY: 'Something with that name is already there.',
  ENOTDIR: 'Part of that path is a file, not a directory.',
  ELOOP: 'Choose a path inside this directory, without links.',
  EACCES: "Visor doesn't have permission to change that.",
  EPERM: "Visor doesn't have permission to change that.",
  ENAMETOOLONG: 'That name is too long.',
  EXDEV: 'That would have to cross onto another disk.',
};

const explained = async <T>(change: () => Promise<T>) => {
  try {
    return await change();
  } catch (error) {
    const code = errorCode(error);
    const problem = code && PROBLEMS[code];

    if (problem) throw invalid(problem);

    throw error;
  }
};

export const createCodeFile = (root: string, path: string) =>
  oneAtATime(root, () =>
    explained(async (): Promise<CodeFile> => {
      const { directory: parent, name } = await codeEntry(root, path, 'file');
      using directory = parent;

      directory.open(name, 'wx', 0o666).close();

      return { path, size: 0, text: '', revision: revisionOf(new Uint8Array()) };
    }),
  );

export const createCodeDirectory = (root: string, path: string) =>
  oneAtATime(root, () =>
    explained(async () => {
      const { directory: parent, name } = await codeEntry(root, path, 'folder');
      using directory = parent;

      directory.mkdir(name);
    }),
  );

export const duplicateCodeFile = (root: string, path: string) =>
  oneAtATime(root, () =>
    explained(async () => {
      const source = await codeEntry(root, path);
      using directory = source.directory;
      using file = directory.open(source.name);
      const { dir, name, ext } = parse(path);

      for (let copy = 1; copy <= 100; copy += 1) {
        const to = join(dir, `${name} copy${copy > 1 ? ` ${copy}` : ''}${ext}`);
        const target = await codeEntry(root, to);
        using parent = target.directory;
        const temporary = `.pi-copy-${randomUUID()}`;

        try {
          using output = parent.open(temporary, 'wx', (await file.stat()).mode);

          await file.copyTo(output);
          parent.move(temporary, parent, target.name);

          return to;
        } catch (error) {
          if (errorCode(error) !== 'EEXIST') throw error;
        } finally {
          parent.discard(temporary);
        }
      }

      throw invalid(PROBLEMS.EEXIST ?? '');
    }),
  );

export const moveCodeEntry = (root: string, from: string, to: string) =>
  oneAtATime(root, () =>
    explained(async () => {
      if (to === from || to.startsWith(`${from}${sep}`)) {
        throw invalid('Choose somewhere outside what’s moving.');
      }

      const source = await codeEntry(root, from);
      using directory = source.directory;

      const target = await codeEntry(
        root,
        to,
        directory.isDirectory(source.name) ? 'folder' : 'file',
      );

      using parent = target.directory;

      directory.move(source.name, parent, target.name);
    }),
  );

export const trashCodeEntry = (root: string, path: string, dataHome?: string) =>
  oneAtATime(root, async () => {
    const { directory: parent, name } = await codeEntry(root, path);
    using directory = parent;

    return await sendToTrash({ directory, name }, join(root, path), dataHome);
  });

export const trashEmptyEntry = (root: string, path: string, dataHome?: string) =>
  oneAtATime(root, async () => {
    const source = await codeEntry(root, path).catch((error: unknown) => {
      if (isMissing(error)) throw invalid('That isn’t empty any more, so it stays.');

      throw error;
    });

    using directory = source.directory;
    const entry = directory.entries().find(({ name }) => name === source.name);

    if (!entry) throw invalid('That isn’t empty any more, so it stays.');

    if (entry.directory) {
      using child = directory.child(source.name);

      if (child.entries().length) throw invalid('That isn’t empty any more, so it stays.');
    } else {
      using file = directory.open(source.name);

      if ((await file.stat()).size !== 0) throw invalid('That isn’t empty any more, so it stays.');
    }

    // Trash preserves contents added by external writers, who do not share Visor's lock.
    return await sendToTrash(source, join(root, path), dataHome);
  });

export const restoreCodeEntry = (root: string, path: string, name: string, dataHome?: string) =>
  oneAtATime(root, () =>
    explained(() =>
      restoreFromTrash(name, () => codeEntry(root, path, 'file'), join(root, path), dataHome),
    ),
  );
