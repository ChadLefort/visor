import { join } from 'node:path';

import { DEFAULT_WINDOW_LOOK, WindowLookSchema } from '@visor/shared/appearance/window-look';
import type { WindowLook } from '@visor/shared/appearance/window-look';
import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';

export const WINDOW_LOOK_FILE = 'desktop-window.json';

export const readWindowLook = async (root: string): Promise<WindowLook> => {
  try {
    return (
      WindowLookSchema.safeParse(await Bun.file(join(root, WINDOW_LOOK_FILE)).json()).data ??
      DEFAULT_WINDOW_LOOK
    );
  } catch {
    return DEFAULT_WINDOW_LOOK;
  }
};

export const writeWindowLook = (root: string, look: WindowLook) =>
  writeFileAtomic(join(root, WINDOW_LOOK_FILE), `${JSON.stringify(look)}\n`);
