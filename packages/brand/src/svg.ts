import { ONE_DARK } from '@visor/shared/appearance/themes';

import { MASCOT_TILE, MASCOT_VIEW_BOX, toneColor } from './mascot';
import { MASCOT_LAYERS, MASCOT_SIZE } from './mascot-mark';

// A CSS colour like var(--accent) only works as a style; presentation attributes take plain colours.
const paint = (color: string) =>
  color.startsWith('#') ? `fill="${color}"` : `style="fill:${color}"`;

export const mascotPaths = (glow: string = ONE_DARK.accent) =>
  MASCOT_LAYERS.map(({ tone, d }) => `<path ${paint(toneColor(tone, glow))} d="${d}"/>`).join('');

export const mascotSvg = () =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MASCOT_VIEW_BOX}">${mascotPaths()}</svg>\n`;

export const mascotIconSvg = () => {
  const { mark, radius } = MASCOT_TILE;
  const start = (MASCOT_SIZE - mark) / 2;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MASCOT_VIEW_BOX}"><rect width="${MASCOT_SIZE}" height="${MASCOT_SIZE}" rx="${radius}" fill="${ONE_DARK.bg}"/><svg x="${start}" y="${start}" width="${mark}" height="${mark}" viewBox="${MASCOT_VIEW_BOX}">${mascotPaths()}</svg></svg>\n`;
};
