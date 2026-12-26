import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { release } from 'node:os';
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

const WSL_KERNEL = /microsoft/i;

// oxlint-disable-next-line visor/comments -- WSL adds the Windows PATH to a distro's, and npm's folders there hold sh scripts that run Windows programs
const WINDOWS_DRIVE = /^\/mnt\/[a-z](?:\/|$)/;

// oxlint-disable-next-line visor/comments
// `Bun.which` follows a relative PATH entry, which would find a project's own file.
export const absoluteDirectories = (path = process.env.PATH ?? '', kernel = release()) =>
  path
    .split(delimiter)
    .filter(
      (directory) =>
        isAbsolute(directory) && !(WSL_KERNEL.test(kernel) && WINDOWS_DRIVE.test(directory)),
    );

export const searchPath = (path?: string) =>
  [...new Set([...absoluteDirectories(path), ...installDirectories()])].join(delimiter);

export const which = (name: string) => Bun.which(name, { PATH: searchPath() }) ?? undefined;

const isExecutable = (path: string) =>
  access(path, constants.X_OK).then(
    () => true,
    () => false,
  );

export type CommandLookup = {
  home?: string;
  path?: string;
  executable?: (path: string) => Promise<boolean>;
};

export const findCommand = async (
  name: string,
  {
    home = homeDirectory(),
    path = process.env.PATH ?? '',
    executable = isExecutable,
  }: CommandLookup = {},
  fallbacks: readonly string[] = [],
) => {
  const candidates = [...installDirectories(home), ...absoluteDirectories(path)].map((directory) =>
    join(directory, name),
  );

  for (const candidate of [...candidates, ...fallbacks]) {
    if (await executable(candidate)) return candidate;
  }

  return undefined;
};
