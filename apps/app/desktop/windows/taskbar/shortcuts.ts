import { readdir } from 'node:fs/promises';
import { win32 } from 'node:path';

import type { AppIdentity, Shell } from './shell';

const PINNED = win32.join(
  'Microsoft',
  'Internet Explorer',
  'Quick Launch',
  'User Pinned',
  'TaskBar',
);

const shortcutsIn = async (folder: string) => {
  try {
    const names = await readdir(folder);

    return names
      .filter((name) => name.toLowerCase().endsWith('.lnk'))
      .map((name) => win32.join(folder, name));
  } catch {
    return [];
  }
};

const read = (shell: Shell, path: string) => {
  try {
    return shell.readShortcut(path);
  } catch {
    // oxlint-disable-next-line visor/comments -- these folders hold every app's shortcuts, and Windows refuses to read a damaged one
    // One that can't be read isn't the app's own.
    return undefined;
  }
};

export const dressShortcuts = async (shell: Shell, app: AppIdentity, icon: string) => {
  const folders = [
    shell.folder('programs'),
    shell.folder('desktop'),
    win32.join(shell.folder('roaming'), PINNED),
  ];

  const paths = (await Promise.all(folders.map(shortcutsIn))).flat();

  for (const path of paths) {
    const shortcut = read(shell, path);
    const ours = shortcut?.target.toLowerCase() === app.launcher.toLowerCase();

    if (ours && shortcut?.icon !== icon) shell.changeShortcut(path, app, icon);
  }
};
