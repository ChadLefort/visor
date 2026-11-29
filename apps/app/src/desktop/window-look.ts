import { join } from 'node:path';

import { DEFAULT_WINDOW_LOOK, WindowLookSchema } from '@visor/shared/appearance/window-look';
import type { WindowLook } from '@visor/shared/appearance/window-look';
import * as z from 'zod';

import { writeFileAtomic } from '~/server/files/write-atomic';

const FILE = 'desktop-window.json';

export const readWindowLook = async (root: string): Promise<WindowLook> => {
  try {
    const saved: unknown = await Bun.file(join(root, FILE)).json();

    return z.validate(WindowLookSchema, saved)
      ? { opacity: saved.opacity, blur: saved.blur }
      : DEFAULT_WINDOW_LOOK;
  } catch {
    return DEFAULT_WINDOW_LOOK;
  }
};

export const writeWindowLook = (root: string, look: WindowLook) =>
  writeFileAtomic(join(root, FILE), `${JSON.stringify(look)}\n`);
