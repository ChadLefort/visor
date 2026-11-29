import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';

// Bun caches os.homedir() at startup; reading HOME first keeps Node's semantics for test homes.
export const homeDirectory = () => process.env.HOME || homedir();

export const folderOrHome = async (folder: string | undefined, home = homeDirectory()) => {
  const present =
    folder &&
    (await stat(folder).then(
      (info) => info.isDirectory(),
      () => /* A folder that's gone or unreadable can't hold a shell. */ false,
    ));

  return present ? folder : home;
};
