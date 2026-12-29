import { join } from 'node:path';

import { appIconPng } from '@visor/brand/image.node';

import { STAGED } from './stage-layout';

export const createLinuxIcon = async (project: string) => {
  const icon = join(project, STAGED.linuxIcon);

  await Bun.write(icon, appIconPng(512));

  return icon;
};
