import { ONE_DARK } from '@visor/shared/appearance/themes';

import { LAUNCH_BACKGROUND } from './palette';
import { SENTINEL_SIZE, SENTINEL_VIEW_BOX, toneColor } from './sentinel';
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
export const sentinelIconSvg = () =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${SENTINEL_VIEW_BOX}"><rect width="${SENTINEL_SIZE}" height="${SENTINEL_SIZE}" rx="12" fill="${LAUNCH_BACKGROUND}"/><svg x="4" y="4" width="56" height="56" viewBox="${SENTINEL_VIEW_BOX}" shape-rendering="crispEdges">${sentinelPaths()}</svg></svg>\n`;
