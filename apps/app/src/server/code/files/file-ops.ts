import { randomUUID } from 'node:crypto';
import { basename, join, parse, sep } from 'node:path';

import { getLogger } from '@logtape/logtape';
import type { CodeFile } from '@visor/shared/code/code';
import { isMissing } from '@visor/shared/fs-errors';
import { WorkflowControlError } from '@visor/shared/responses';

import { openDirectory, readAccess } from '~/server/files/access';
import type { Handle } from '~/server/files/access';
import { safeEnvironment } from '~/server/processes/environment';
import { homeDirectory } from '~/server/runtime/home';

import { codeEntry } from './code-access';
import { oneAtATime, revisionOf } from './revision';

const logger = getLogger(['visor', 'code', 'files']);

const invalid = (message: string) => new WorkflowControlError('invalid-request', message);

const PROBLEMS: Record<string, string> = {
  EEXIST: 'Something with that name is already there.',
  ENOTEMPTY: 'Something with that name is already there.',
  ENOTDIR: 'Part of that path is a file, not a folder.',
  ELOOP: 'Choose a path inside this folder, without links.',
  EACCES: "Visor doesn't have permission to change that.",
  EPERM: "Visor doesn't have permission to change that.",
  ENAMETOOLONG: 'That name is too long.',
  EXDEV: 'That would have to cross onto another disk.',
};

const explained = async <T>(change: () => Promise<T>) => {
  try {
    return await change();
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    const problem = code && PROBLEMS[code];

    if (problem) throw invalid(problem);

    throw error;
  }
};

export const createCodeFile = (folder: string, path: string) =>
  oneAtATime(folder, () =>
    explained(async (): Promise<CodeFile> => {
      const { directory: parent, name } = await codeEntry(folder, path, 'file');
      using directory = parent;

      directory.open(name, 'wx', 0o666).close();

      return { path, size: 0, text: '', revision: revisionOf(new Uint8Array()) };
    }),
  );

export const createCodeFolder = (folder: string, path: string) =>
  oneAtATime(folder, () =>
    explained(async () => {
      const { directory: parent, name } = await codeEntry(folder, path, 'folder');
      using directory = parent;

      directory.mkdir(name);
    }),
  );

export const duplicateCodeFile = (folder: string, path: string) =>
  oneAtATime(folder, () =>
    explained(async () => {
      const source = await codeEntry(folder, path);
      using directory = source.directory;
      using file = directory.open(source.name);
      const { dir, name, ext } = parse(path);

      for (let copy = 1; copy <= 100; copy += 1) {
        const to = join(dir, `${name} copy${copy > 1 ? ` ${copy}` : ''}${ext}`);
        const target = await codeEntry(folder, to);
        using parent = target.directory;
        const temporary = `.pi-copy-${randomUUID()}`;

        try {
          using output = parent.open(temporary, 'wx', (await file.stat()).mode);

          await file.copyTo(output);
          parent.move(temporary, parent, target.name);

          return to;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        } finally {
          parent.discard(temporary);
        }
      }

      throw invalid(PROBLEMS.EEXIST ?? '');
    }),
  );

export const moveCodeEntry = (folder: string, from: string, to: string) =>
  oneAtATime(folder, () =>
    explained(async () => {
      if (to === from || to.startsWith(`${from}${sep}`)) {
        throw invalid('Choose somewhere outside what’s moving.');
      }

      const source = await codeEntry(folder, from);
      using directory = source.directory;

      const target = await codeEntry(
        folder,
        to,
        directory.isDirectory(source.name) ? 'folder' : 'file',
      );

      using parent = target.directory;

      directory.move(source.name, parent, target.name);
    }),
  );

const encodedPath = (path: string) => path.split(sep).map(encodeURIComponent).join(sep);

const linuxDataHome = () => process.env.XDG_DATA_HOME || join(homeDirectory(), '.local', 'share');

type Entry = { directory: Handle; name: string };

// The pinned parent's path, since the Mac's Trash takes paths; the timeout stops the tool itself.
const trashOnMac = async ({ directory, name }: Entry) => {
  const trash = Bun.spawn(['/usr/bin/trash', join(directory.path, name)], {
    env: safeEnvironment(),
    stdout: 'ignore',
    stderr: 'ignore',
    timeout: 15_000,
  });

  if ((await trash.exited) !== 0) throw new Error('trash failed');
};

const sendToTrash = async (source: Entry, target: string, dataHome?: string) => {
  try {
    if (process.platform === 'darwin' && !dataHome) {
      await trashOnMac(source);

      return {};
    }

    const trash = join(dataHome ?? linuxDataHome(), 'Trash');

    using root = await openDirectory(trash, true);
    using files = root.child('files', true);
    using info = root.child('info', true);
    const date = new Date();

    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 19);

    const description = Buffer.from(
      `[Trash Info]\nPath=${encodedPath(target)}\nDeletionDate=${localDate}\n`,
    );

    for (let copy = 1; ; copy += 1) {
      const name = copy === 1 ? basename(target) : `${basename(target)}.${copy}`;
      let claimed = false;

      try {
        using manifest = info.open(`${name}.trashinfo`, 'wx');

        claimed = true;
        manifest.write(description);
        source.directory.move(source.name, files, name);

        return { restore: name };
      } catch (error) {
        if (claimed) info.remove(`${name}.trashinfo`);

        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
  } catch (error) {
    logger.warn('Moving a code entry to the Trash failed: {error}', { error });
    throw invalid('Visor couldn’t move that to the Trash, so it’s still there.');
  }
};

export const trashCodeEntry = (folder: string, path: string, dataHome?: string) =>
  oneAtATime(folder, async () => {
    const { directory: parent, name } = await codeEntry(folder, path);
    using directory = parent;

    return await sendToTrash({ directory, name }, join(folder, path), dataHome);
  });

export const trashEmptyEntry = (folder: string, path: string, dataHome?: string) =>
  oneAtATime(folder, async () => {
    const source = await codeEntry(folder, path).catch((error: unknown) => {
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
    return await sendToTrash(source, join(folder, path), dataHome);
  });

export const restoreCodeEntry = (folder: string, path: string, name: string, dataHome?: string) =>
  oneAtATime(folder, () =>
    explained(async () => {
      if (!dataHome && process.platform === 'darwin') {
        throw invalid('This system’s Trash has no way back, so put it back from there.');
      }

      const destination = await codeEntry(folder, path, 'file');
      using directory = destination.directory;
      const unknown = invalid('That’s no longer in the Trash, so Visor can’t put it back.');

      if (!name || name !== basename(name) || name === '.' || name === '..') throw unknown;

      const trash = join(dataHome ?? linuxDataHome(), 'Trash');

      const description = await readAccess(
        join(trash, 'info', `${name}.trashinfo`),
        64 * 1024,
      ).catch((error: unknown) => {
        if (isMissing(error)) throw unknown;

        throw error;
      });

      if (
        !description
          .toString()
          .split('\n')
          .includes(`Path=${encodedPath(join(folder, path))}`)
      ) {
        throw unknown;
      }

      using root = await openDirectory(trash);
      using files = root.child('files');
      using info = root.child('info');

      files.move(name, directory, destination.name);
      info.remove(`${name}.trashinfo`);
    }),
  );
