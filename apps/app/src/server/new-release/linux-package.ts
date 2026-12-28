import { existsSync } from 'node:fs';

import {
  LINUX_APP_DIRECTORY,
  LINUX_PACKAGE,
  linuxPackageName,
} from '@visor/shared/build/desktop-runtime';
import type { LinuxPackage } from '@visor/shared/build/desktop-runtime';
import { releaseDownload } from '@visor/shared/site';

import type { InstalledAs } from './install';

const link = (version: string, name: string) => `${releaseDownload(version)}/${name}`;

// oxlint-disable-next-line visor/comments -- apt installs a file or a package's name, never an address
const withApt = (version: string) => {
  const name = linuxPackageName.deb(version);

  return `curl -LO ${link(version, name)} && sudo apt install ./${name}`;
};

const COMMANDS: Record<LinuxPackage, (version: string) => string> = {
  apt: withApt,
  dnf: (version) => `sudo dnf install ${link(version, linuxPackageName.rpm(version))}`,
  pacman: (version) => `sudo pacman -U ${link(version, linuxPackageName.arch(version))}`,
};

export const packageCommand = (name: LinuxPackage, version: string) => COMMANDS[name](version);

const packageHere = (exists: (path: string) => boolean): LinuxPackage => {
  if (exists(`/var/lib/dpkg/info/${LINUX_PACKAGE}.list`)) return 'apt';

  return exists('/usr/bin/pacman') ? 'pacman' : 'dnf';
};

export const fromLinuxPackage = (
  program: string,
  exists: (path: string) => boolean = existsSync,
): InstalledAs | undefined => {
  if (!program.startsWith(`${LINUX_APP_DIRECTORY}/`)) return undefined;

  const name = packageHere(exists);

  return { package: name, command: COMMANDS[name] };
};
