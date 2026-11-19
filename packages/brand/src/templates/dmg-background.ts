import { ONE_DARK } from '@visor/shared/appearance/themes';

import { BRAND_COLORS } from '../palette';
import { SENTINEL_VIEW_BOX } from '../sentinel';
import { sentinelPaths } from '../svg';
import { TAGLINE, WORDMARK } from '../wordmark';
import { FONT_FACE } from './fonts';

/**
 * The DMG window's background. Finder opens the window at 640 by 400; the rest is the page, so a
 * window someone resizes, or a tiling window manager stretches, never shows Finder's white.
 */
export const DMG_BACKGROUND = { width: 2560, height: 1600 };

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

// The site header's pixel grid: a 2 pixel dot every 24, in the faint border colour.
const GRID = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24'%3E%3Crect x='11' y='11' width='2' height='2'/%3E%3C/svg%3E")`;

const STYLE = `${FONT_FACE}
html, body { margin: 0; }
body {
  position: relative;
  width: ${DMG_BACKGROUND.width}px;
  height: ${DMG_BACKGROUND.height}px;
  overflow: hidden;
  background: ${ONE_DARK.bg};
  font-family: '${WORDMARK.font}';
}
body::before {
  content: '';
  position: absolute;
  inset: 0;
  background: ${ONE_DARK.borderSubtle};
  mask: ${GRID} repeat;
}
.tile {
  position: absolute;
  top: 118px;
  width: 164px;
  height: 164px;
  box-sizing: border-box;
  border: 1px solid ${ONE_DARK.border};
  border-radius: 16px;
  background: ${ONE_DARK.panel};
}
.label {
  position: absolute;
  top: 256px;
  width: 132px;
  height: 22px;
  border-radius: 11px;
  background: ${ONE_DARK.dim};
}
.arrow { position: absolute; width: 10px; height: 10px; background: ${ONE_DARK.accent}; }
.lockup {
  position: absolute;
  top: 27px;
  left: 0;
  width: 640px;
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 18px;
}
.sentinel {
  width: 64px;
  height: 64px;
  filter: drop-shadow(0 0 10px color-mix(in srgb, ${BRAND_COLORS.accent} 18%, transparent));
}
.name {
  margin: 0 -0.14em 0 0;
  font-size: 34px;
  line-height: 1;
  font-weight: ${WORDMARK.weight};
  letter-spacing: ${WORDMARK.tracking};
  color: ${ONE_DARK.text};
}
.tag {
  margin: 8px 0 0;
  font-size: 13px;
  line-height: 1.2;
  font-weight: ${WORDMARK.weight};
  color: ${ONE_DARK.muted};
}
.cursor {
  display: inline-block;
  width: 0.55em;
  height: 0.95em;
  margin-left: 0.08em;
  vertical-align: -0.1em;
  background: ${ONE_DARK.accent};
}`;

// Two panel tiles that Visor.app and Applications sit on (dmg-settings.py places them at 170,200
// and 470,200), a dim strip under each label that Finder's black (light mode) and white (dark mode)
// label text both read on, and the teal arrow. Above them, the banner's lockup: Sentinel, the
// wordmark, and the tagline as it ends up once the site has typed it, block cursor and all.
export const dmgBackgroundHtml = () => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
${STYLE}
</style>
</head>
<body>
<div class="tile" style="left: 88px"></div>
<div class="tile" style="left: 388px"></div>
<div class="label" style="left: 104px"></div>
<div class="label" style="left: 404px"></div>
${ARROW.map(([x, y]) => `<div class="arrow" style="left: ${x}px; top: ${y}px"></div>`).join('\n')}
<div class="lockup">
<svg class="sentinel" viewBox="${SENTINEL_VIEW_BOX}" shape-rendering="crispEdges">${sentinelPaths()}</svg>
<div>
<h1 class="name">${WORDMARK.text}</h1>
<p class="tag">${TAGLINE}<span class="cursor"></span></p>
</div>
</div>
</body>
</html>
`;
