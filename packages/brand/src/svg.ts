import { ONE_DARK } from '@visor/shared/appearance/themes';

import {
  markStart,
  MASCOT_SIZE,
  MASCOT_TILE,
  MASCOT_VIEW_BOX,
  mascotCentre,
  toneColor,
} from './mascot';
import { MASCOT_LAYERS } from './mascot-mark';
import { LAUNCH_BACKGROUND } from './palette';

// A CSS colour like var(--accent) only works as a style; presentation attributes take plain colours.
const paint = (color: string) =>
  color.startsWith('#') ? `fill="${color}"` : `style="fill:${color}"`;

/** The mascot's paths in its 64 pixel grid, the eye in `glow` and its edge in `glowdim`. */
export const mascotPaths = (glow: string = ONE_DARK.accent, glowdim?: string) =>
  MASCOT_LAYERS.map(
    ({ tone, d }) => `<path ${paint(toneColor(tone, glow, glowdim))} d="${d}"/>`,
  ).join('');

/** The bare mark, for any background. */
export const mascotSvg = () =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MASCOT_VIEW_BOX}" shape-rendering="crispEdges">${mascotPaths()}</svg>\n`;

/** The mark on a rounded panel tile, as the favicon and the README draw it. */
export const mascotIconSvg = () => {
  const [centreX, centreY] = mascotCentre();
  const { mark, radius } = MASCOT_TILE;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MASCOT_VIEW_BOX}"><rect width="${MASCOT_SIZE}" height="${MASCOT_SIZE}" rx="${radius}" fill="${LAUNCH_BACKGROUND}"/><svg x="${markStart(MASCOT_SIZE, centreX, mark)}" y="${markStart(MASCOT_SIZE, centreY, mark)}" width="${mark}" height="${mark}" viewBox="${MASCOT_VIEW_BOX}" shape-rendering="crispEdges">${mascotPaths()}</svg></svg>\n`;
};
