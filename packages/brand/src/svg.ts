import { ONE_DARK } from '@visor/shared/appearance/themes';

import { LAUNCH_BACKGROUND } from './palette';
import {
  markStart,
  SENTINEL_SIZE,
  SENTINEL_TILE,
  SENTINEL_VIEW_BOX,
  sentinelCentre,
  toneColor,
} from './sentinel';
import { SENTINEL_LAYERS } from './sentinel-mark';

// A CSS colour like var(--accent) only works as a style; presentation attributes take plain colours.
const paint = (color: string) =>
  color.startsWith('#') ? `fill="${color}"` : `style="fill:${color}"`;

/** Sentinel's paths in its 64 pixel grid, the eye in `glow` and its edge in `glowdim`. */
export const sentinelPaths = (glow: string = ONE_DARK.accent, glowdim?: string) =>
  SENTINEL_LAYERS.map(
    ({ tone, d }) => `<path ${paint(toneColor(tone, glow, glowdim))} d="${d}"/>`,
  ).join('');

/** The bare mark, for any background. */
export const sentinelSvg = () =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${SENTINEL_VIEW_BOX}" shape-rendering="crispEdges">${sentinelPaths()}</svg>\n`;

/** The mark on a rounded panel tile, as the favicon and the README draw it. */
export const sentinelIconSvg = () => {
  const [centreX, centreY] = sentinelCentre();
  const { mark, radius } = SENTINEL_TILE;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${SENTINEL_VIEW_BOX}"><rect width="${SENTINEL_SIZE}" height="${SENTINEL_SIZE}" rx="${radius}" fill="${LAUNCH_BACKGROUND}"/><svg x="${markStart(SENTINEL_SIZE, centreX, mark)}" y="${markStart(SENTINEL_SIZE, centreY, mark)}" width="${mark}" height="${mark}" viewBox="${SENTINEL_VIEW_BOX}" shape-rendering="crispEdges">${sentinelPaths()}</svg></svg>\n`;
};
