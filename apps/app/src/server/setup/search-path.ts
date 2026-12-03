import { delimiter, isAbsolute, join } from 'node:path';

import { homeDirectory } from '~/server/runtime/home';

export const userBinDirectory = (home = homeDirectory()) => join(home, '.local/bin');

// oxlint-disable-next-line visor/comments
/**
 * Where user installs, Homebrew and Linuxbrew put commands, which an app opened from the Dock has no
 * PATH for. Linuxbrew's directory is only looked in on Linux: on a Mac /home is an automount, and every
 * look there waits on it for tens of milliseconds, finding nothing.
 */
export const installDirectories = (home = homeDirectory(), platform = process.platform) => [
  userBinDirectory(home),
  '/opt/homebrew/bin',
  ...(platform === 'linux' ? ['/home/linuxbrew/.linuxbrew/bin'] : []),
  '/usr/local/bin',
];

// oxlint-disable-next-line visor/comments
// A relative directory would find a project's own file wherever Visor started, and `Bun.which` follows one.
export const absoluteDirectories = (path = process.env.PATH ?? '') =>
  path.split(delimiter).filter((directory) => isAbsolute(directory));

export const searchPath = (path?: string) =>
  [...new Set([...absoluteDirectories(path), ...installDirectories()])].join(delimiter);

export const which = (name: string) => Bun.which(name, { PATH: searchPath() }) ?? undefined;
