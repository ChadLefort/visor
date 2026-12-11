import type { ProjectColor } from './projects';

export const repositoryName = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path;

export const projectTone = (color?: ProjectColor) =>
  !color || color === 'default' ? 'muted' : color;
