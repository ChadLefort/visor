import { channels, ONE_DARK } from '@visor/shared/appearance/themes';
import type { Palette } from '@visor/shared/appearance/themes';

import { sentinelInks } from '../dither/inks';
import { canvasCss, pageHtml } from './page';
import { NAME, NAME_AND_TAGLINE, sentinelPage, tinted, wordsCss } from './sentinel-page';

export const THUMBNAIL = { width: 1280, height: 720 };

export const INTRO_FILES = { 'portrait.png': 'packages/brand/src/templates/intro-portrait.png' };
export const PORTRAIT_DOTS = 240;

const inked = (palette: Palette) => {
  const { shell, accent, shade } = sentinelInks({
    page: channels(palette.bg),
    text: channels(palette.text),
    dim: channels(palette.dim),
    accent: channels(palette.accent),
  });

  return [0, 1, 2]
    .map((channel) => [shell, accent, shade].map((ink) => (ink[channel] ?? 0) / 255).join(' '))
    .map((row) => `${row} 0 0`)
    .join(' ');
};

export const tourThumbnailHtml = (palette: Palette = ONE_DARK) =>
  sentinelPage({
    size: THUMBNAIL,
    palette,
    eye: { x: 277, y: 57, radius: 80, gaze: { x: -0.5, y: 0.45 } },
    css: `.words { left: 72px; bottom: 104px; }
h1 { font-size: 200px; }
.tag { font-size: 38px; }`,
    body: `<div class="words">${NAME_AND_TAGLINE}</div>`,
  });

export const introThumbnailHtml = (palette: Palette = ONE_DARK) =>
  pageHtml(
    `${canvasCss(THUMBNAIL, palette.bg)}
${wordsCss(palette)}
.pane { position: absolute; top: 44px; bottom: 44px; border-radius: 22px; }
.speaker { left: 44px; width: 640px; background: ${tinted(palette, 28)}; }
.title { left: 698px; right: 44px; background: ${tinted(palette, 11)}; }
.portrait {
  position: absolute;
  top: 0;
  left: 14px;
  width: ${THUMBNAIL.height}px;
  height: ${THUMBNAIL.height}px;
  image-rendering: pixelated;
  filter: url(#inks);
  clip-path: inset(0 50px 44px 30px round 0 0 22px 22px);
}
.words { left: 742px; top: 250px; }
h1 { font-size: 142px; }
p { color: ${palette.accent}; font-size: 48px; }`,
    `<div class="pane speaker"></div>
<div class="pane title"></div>
<svg width="0" height="0"><filter id="inks" color-interpolation-filters="sRGB"><feColorMatrix values="${inked(palette)} 0 0 0 1 0"/></filter></svg>
<img class="portrait" alt="" src="portrait.png">
<div class="words"><p>why i built</p>${NAME}</div>`,
  );
