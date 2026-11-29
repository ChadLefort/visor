import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { appIconPng, macIconset } from '@visor/brand/image.node';

import { STAGED } from './stage-layout';

export const createDesktopIcon = async (project: string) => {
  const iconset = join(project, STAGED.macIcons);

  await mkdir(iconset, { recursive: true });

  for (const { name, png } of macIconset()) await Bun.write(join(iconset, name), png);

  return iconset;
};

export const createLinuxIcon = async (project: string) => {
  const icon = join(project, STAGED.linuxIcon);

  await Bun.write(icon, appIconPng(512));

  return icon;
};
