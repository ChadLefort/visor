import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';

import { appIco, trayIco } from './ico';

const SETTLED_MS = 500;

type ThemeIconOptions = {
  folder: string;
  wear: (icons: { app: string; tray: string }, redrawn: boolean) => Promise<void>;
  report: (error: unknown) => void;
};

const replaced = async (path: string, picture: Uint8Array) => {
  const file = Bun.file(path);

  if ((await file.exists()) && Bun.hash(await file.bytes()) === Bun.hash(picture)) return false;

  await writeFileAtomic(path, picture);

  return true;
};

// oxlint-disable-next-line visor/comments -- the taskbar keeps a pinned button's picture by the path of its icon file, and redraws it only for that path
/** Draws the app's icons in the theme's color, always in the same two files. */
export const createThemeIcon = ({ folder, wear, report }: ThemeIconOptions) => {
  const icons = { app: join(folder, 'visor.ico'), tray: join(folder, 'tray.ico') };
  let worn = '';
  let settling: ReturnType<typeof setTimeout> | undefined;
  let changing = Promise.resolve();

  const change = async (accent: string) => {
    if (accent === worn) return;

    try {
      await mkdir(folder, { recursive: true });
      await replaced(icons.tray, trayIco(accent));
      await wear(icons, await replaced(icons.app, appIco(accent)));
      worn = accent;
    } catch (error) {
      report(error);
    }
  };

  const now = (accent: string) => {
    changing = changing.then(() => change(accent));

    return changing;
  };

  return {
    now,
    soon: (accent: string) => {
      clearTimeout(settling);
      settling = setTimeout(() => void now(accent), SETTLED_MS);
    },
  };
};
