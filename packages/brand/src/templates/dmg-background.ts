import { ONE_DARK } from '@visor/shared/appearance/themes';

import { SENTINEL_SIZE } from '../sentinel';
import { sentinelPaths } from '../svg';

// The arrow from Visor.app to Applications, in square blocks like the mark's own pixels.
const ARROW = [
  [272, 195],
  [286, 195],
  [300, 195],
  [314, 195],
  [328, 195],
  [342, 195],
  [356, 195],
  [342, 181],
  [342, 209],
  [328, 167],
  [328, 223],
];

/**
 * The DMG window's background. Finder opens it at 640 by 400; the rest is the page colour, so a
 * window someone resizes, or a tiling window manager stretches, never shows Finder's white.
 */
export const dmgBackgroundSvg =
  () => `<svg xmlns="http://www.w3.org/2000/svg" width="2560" height="1600" viewBox="0 0 2560 1600">
  <!-- Written by bun run brand:build from packages/brand/src/templates/dmg-background.ts. Two panel
       tiles that Visor.app and Applications sit on (dmg-settings.py places them at 170,200 and
       470,200), a dim strip under each label that Finder's black (light mode) and white (dark mode)
       label text both read on, Sentinel one screen pixel to a mark pixel, and the teal arrow. -->
  <rect width="2560" height="1600" fill="${ONE_DARK.bg}"/>
  <rect x="88" y="118" width="164" height="164" rx="16" fill="${ONE_DARK.panel}" stroke="${ONE_DARK.border}"/>
  <rect x="388" y="118" width="164" height="164" rx="16" fill="${ONE_DARK.panel}" stroke="${ONE_DARK.border}"/>
  <rect x="104" y="256" width="132" height="22" rx="11" fill="${ONE_DARK.dim}"/>
  <rect x="404" y="256" width="132" height="22" rx="11" fill="${ONE_DARK.dim}"/>
  <g fill="${ONE_DARK.accent}">
${ARROW.map(([x, y]) => `    <rect x="${x}" y="${y}" width="10" height="10"/>`).join('\n')}
  </g>
  <g transform="translate(${320 - SENTINEL_SIZE / 2} 28)" shape-rendering="crispEdges">${sentinelPaths()}</g>
</svg>
`;
