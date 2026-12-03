import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';

// Bun caches os.homedir() at startup; reading HOME first keeps Node's semantics for test homes.
export const homeDirectory = () => process.env.HOME || homedir();

export const directoryOrHome = async (directory: string | undefined, home = homeDirectory()) => {
  const present =
    directory &&
    (await stat(directory).then(
      (info) => info.isDirectory(),
      () =>
        // oxlint-disable-next-line visor/comments
        /* A directory that's gone or unreadable can't hold a shell. */ false,
    ));

  return present ? directory : home;
};
