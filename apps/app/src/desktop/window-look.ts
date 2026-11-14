import { join } from 'node:path';

import {
  DEFAULT_WINDOW_LOOK,
  type WindowLook,
  WindowLookSchema,
} from '@visor/shared/appearance/window-look';
import * as z from 'zod';

import { writeFileAtomic } from '@/server/files/write-atomic';

// The Mac app's own setting, beside the profile it opens, since only its window has one.
const FILE = 'desktop-window.json';

/** The window's saved look, or the opaque default when there's none or it can't be read. */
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

/** Saves the window's look, through a temporary file so a crash never leaves half of one. */
export const writeWindowLook = (root: string, look: WindowLook) =>
  writeFileAtomic(join(root, FILE), `${JSON.stringify(look)}\n`);
