import { ONE_DARK } from '@visor/shared/appearance/themes';

import { WORDMARK } from '../wordmark';
import { sentinelPage } from './sentinel-page';

/**
 * The DMG window's background. Finder opens the window at 640 by 400; the rest is the page, so a
 * window someone resizes, or a tiling window manager stretches, never shows Finder's white.
 */
export const DMG_BACKGROUND = { width: 2560, height: 1600 };

// oxlint-disable-next-line visor/comments -- Finder and dmgbuild layout quirks
/**
 * Finder's window, which desktop/mac-release.ts hands dmgbuild: the app and Applications sit on the
 * tiles at `icons`, and the background and volume icon dmgbuild adds go to `hidden`, the
 * background's far corner, out of sight when Finder shows hidden files, even in a window a tiling
 * window manager stretches.
 */
export const DMG_WINDOW = {
  width: 640,
  height: 400,
  icons: [170, 470],
  iconY: 200,
  hidden: [
    [2240, 1480],
    [2400, 1480],
  ],
};

const TILE = 164;
const LABEL = 132;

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

const STYLE = `.tile {
  position: absolute;
  top: ${DMG_WINDOW.iconY - TILE / 2}px;
  width: ${TILE}px;
  height: ${TILE}px;
  box-sizing: border-box;
  border: 1px solid ${ONE_DARK.border};
  border-radius: 16px;
  background: ${ONE_DARK.panel};
}
.label {
  position: absolute;
  top: 256px;
  width: ${LABEL}px;
  height: 22px;
  border-radius: 11px;
  background: ${ONE_DARK.dim};
}
.arrow { position: absolute; width: 10px; height: 10px; background: ${ONE_DARK.accent}; }
.name {
  position: absolute;
  top: 42px;
  left: 0;
  width: ${DMG_WINDOW.width}px;
  margin: 0;
  font-size: 34px;
  line-height: 1;
  font-weight: ${WORDMARK.weight};
  letter-spacing: ${WORDMARK.tracking};
  text-align: center;
  text-indent: ${WORDMARK.tracking};
  color: ${ONE_DARK.text};
}`;

// Dim strips under each icon label stay readable for Finder's black (light mode) and white (dark mode) text.
export const dmgBackgroundHtml = () =>
  sentinelPage({
    size: DMG_BACKGROUND,
    eye: { x: 80, y: 162, radius: 55, gaze: { x: 0, y: -0.8 } },
    css: STYLE,
    body: `${DMG_WINDOW.icons.map((x) => `<div class="tile" style="left: ${x - TILE / 2}px"></div>`).join('\n')}
${DMG_WINDOW.icons.map((x) => `<div class="label" style="left: ${x - LABEL / 2}px"></div>`).join('\n')}
${ARROW.map(([x, y]) => `<div class="arrow" style="left: ${x}px; top: ${y}px"></div>`).join('\n')}
<h1 class="name">${WORDMARK.text}</h1>`,
  });
