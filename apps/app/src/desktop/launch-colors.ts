import { join } from 'node:path';

import {
  DEFAULT_LAUNCH_COLORS,
  type LaunchColors,
  LaunchColorsSchema,
} from '@visor/shared/appearance/launch-colors';
import * as z from 'zod';

import { writeFileAtomic } from '@/server/files/write-atomic';

// Beside the window's look, since only the Mac app's window opens in them.
const FILE = 'desktop-launch.json';

export const readLaunchColors = async (root: string): Promise<LaunchColors> => {
  try {
    const saved: unknown = await Bun.file(join(root, FILE)).json();

    return z.validate(LaunchColorsSchema, saved)
      ? { background: saved.background, accent: saved.accent }
      : DEFAULT_LAUNCH_COLORS;
  } catch {
    return DEFAULT_LAUNCH_COLORS;
  }
};

export const writeLaunchColors = (root: string, colors: LaunchColors) =>
  writeFileAtomic(join(root, FILE), `${JSON.stringify(colors)}\n`);
