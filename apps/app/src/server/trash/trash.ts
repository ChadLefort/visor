import { basename, dirname, join, sep } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { errorCode, isMissing } from '@visor/shared/fs-errors';
import { RequestError } from '@visor/shared/responses';

import { openDirectory, readAccess } from '~/server/files/access';
import type { Handle } from '~/server/files/access';
import { safeEnvironment } from '~/server/processes/environment';
import { homeDirectory } from '~/server/runtime/home';

const logger = getLogger(['visor', 'trash']);

const invalid = (message: string) => new RequestError('invalid-request', message);

const encodedPath = (path: string) => path.split(sep).map(encodeURIComponent).join(sep);

const linuxDataHome = () => process.env.XDG_DATA_HOME || join(homeDirectory(), '.local', 'share');

// oxlint-disable-next-line visor/comments -- symlink swap race
/** An entry by its pinned parent, so a link swapped in along the path can't redirect the move. */
type TrashEntry = { directory: Handle; name: string };

// The pinned parent's path, since the Mac's Trash takes paths; the timeout stops the tool itself.
const trashOnMac = async ({ directory, name }: TrashEntry) => {
  const trash = Bun.spawn(['/usr/bin/trash', join(directory.path, name)], {
    env: safeEnvironment(),
    stdout: 'ignore',
    stderr: 'ignore',
    timeout: 15_000,
  });

  if ((await trash.exited) !== 0) throw new Error('trash failed');
};

export const sendToTrash = async (
  source: TrashEntry,
  target: string,
  dataHome?: string,
): Promise<{ restore?: string }> => {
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

        if (errorCode(error) !== 'EEXIST') throw error;
      }
    }
  } catch (error) {
    logger.warn('Moving an entry to the Trash failed: {error}', { error });
    throw invalid(`Visor couldn’t move ${basename(target)} to the Trash, so it’s still there.`);
  }
};

export const moveToTrash = async (paths: readonly string[]) => {
  for (const path of paths) {
    using directory = await openDirectory(dirname(path));

    await sendToTrash({ directory, name: basename(path) }, path);
  }
};

export const restoreFromTrash = async (
  name: string,
  place: () => Promise<TrashEntry>,
  target: string,
  dataHome?: string,
) => {
  if (!dataHome && process.platform === 'darwin') {
    throw invalid('This system’s Trash has no way back, so put it back from there.');
  }

  const destination = await place();
  using directory = destination.directory;
  const unknown = invalid('That’s no longer in the Trash, so Visor can’t put it back.');

  if (!name || name !== basename(name) || name === '.' || name === '..') throw unknown;

  const trash = join(dataHome ?? linuxDataHome(), 'Trash');

  const description = await readAccess(join(trash, 'info', `${name}.trashinfo`), 64 * 1024).catch(
    (error: unknown) => {
      if (isMissing(error)) throw unknown;

      throw error;
    },
  );

  if (
    !description
      .toString()
      .split('\n')
      .includes(`Path=${encodedPath(target)}`)
  ) {
    throw unknown;
  }

  using root = await openDirectory(trash);
  using files = root.child('files');
  using info = root.child('info');

  files.move(name, directory, destination.name);
  info.remove(`${name}.trashinfo`);
};
