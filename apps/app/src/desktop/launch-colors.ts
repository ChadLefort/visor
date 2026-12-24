import { join } from 'node:path';

import type { Scheme } from '@visor/shared/appearance/themes';
import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';

import { autoLaunchColors, LaunchColorsSchema } from './launch-colors-schema';
import type { LaunchColors } from './launch-colors-schema';

const FILE = 'desktop-launch.json';

export const readLaunchColors = async (root: string, scheme: Scheme): Promise<LaunchColors> => {
  try {
    const kept = LaunchColorsSchema.safeParse(await Bun.file(join(root, FILE)).json()).data;

    return kept && !kept.auto ? kept : autoLaunchColors(scheme);
  } catch {
    return autoLaunchColors(scheme);
  }
};

export const writeLaunchColors = (root: string, colors: LaunchColors) =>
  writeFileAtomic(join(root, FILE), `${JSON.stringify(colors)}\n`);
