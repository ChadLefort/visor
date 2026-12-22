import { join } from 'node:path';

import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';

import { DEFAULT_LAUNCH_COLORS, LaunchColorsSchema } from './launch-colors-schema';
import type { LaunchColors } from './launch-colors-schema';

const FILE = 'desktop-launch.json';

export const readLaunchColors = async (root: string): Promise<LaunchColors> => {
  try {
    return (
      LaunchColorsSchema.safeParse(await Bun.file(join(root, FILE)).json()).data ??
      DEFAULT_LAUNCH_COLORS
    );
  } catch {
    return DEFAULT_LAUNCH_COLORS;
  }
};

export const writeLaunchColors = (root: string, colors: LaunchColors) =>
  writeFileAtomic(join(root, FILE), `${JSON.stringify(colors)}\n`);
