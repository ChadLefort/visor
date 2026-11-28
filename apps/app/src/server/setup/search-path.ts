import { delimiter, isAbsolute, join } from 'node:path';

import { homeDirectory } from '~/server/runtime/home';

/** Where the owner's own commands go, and where Visor links the CLIs it carries. */
export const userBinFolder = (home = homeDirectory()) => join(home, '.local/bin');

/**
 * Where user installs, Homebrew and Linuxbrew put commands, which an app opened from the Dock has no
 * PATH for. Linuxbrew's folder is only looked in on Linux: on a Mac /home is an automount, and every
 * look there waits on it for tens of milliseconds, finding nothing.
 */
export const installFolders = (home = homeDirectory(), platform = process.platform) => [
  userBinFolder(home),
  '/opt/homebrew/bin',
  ...(platform === 'linux' ? ['/home/linuxbrew/.linuxbrew/bin'] : []),
  // Tools a profile expects, like starship on Linux.
  '/usr/local/bin',
];

// A relative folder would find a project's own file wherever Visor started, and `Bun.which` follows one.
export const absoluteFolders = (path = process.env.PATH ?? '') =>
  path.split(delimiter).filter((folder) => isAbsolute(folder));

/** The owner's PATH and then the install folders, for `Bun.which` and the commands it finds. */
export const searchPath = (path?: string) =>
  [...new Set([...absoluteFolders(path), ...installFolders()])].join(delimiter);

/** Where a command is on the search path, if anywhere. */
export const which = (name: string) => Bun.which(name, { PATH: searchPath() }) ?? undefined;
