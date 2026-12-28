import { basename, dirname } from 'node:path';

import { bunExecutable } from '@visor/shared/build/bun-executable.node';
import { unpackedDownload, WINDOWS_BUILDS } from '@visor/shared/build/terminal-package.node';

import { fromHomebrew } from './homebrew';
import type { InstalledAs } from './install';
import { fromLinuxPackage } from './linux-package';
import { removeReplaced, replaceDownload } from './terminal-download';
import { askWindowsApp, takeFailure } from './windows-app';

const fromDownload = (root: string): InstalledAs => {
  const folder = dirname(root);

  return basename(folder) === basename(WINDOWS_BUILDS.directory)
    ? { updateItself: askWindowsApp(folder), takeFailure: () => takeFailure(folder) }
    : { updateItself: replaceDownload(root), removeReplaced: () => removeReplaced(root) };
};

export const installedAs = (
  version: string,
  { program = bunExecutable(), root = unpackedDownload(import.meta.dir) } = {},
): InstalledAs =>
  fromHomebrew(version, { program }) ??
  fromLinuxPackage(program) ??
  (root ? fromDownload(root) : {});
