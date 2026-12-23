import { luminance, ONE_DARK } from '@visor/shared/appearance/themes';
import type { Palette } from '@visor/shared/appearance/themes';

import { NAME, NAME_AND_TAGLINE, sentinelPage } from './sentinel-page';

export const THUMBNAIL = { width: 1280, height: 720 };

export const INTRO_FILES = { 'photo.webp': 'packages/brand/src/templates/intro-photo.webp' };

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
  sentinelPage({
    size: THUMBNAIL,
    palette,
    // oxlint-disable-next-line visor/comments -- a property of the photo file
    // The photo was cut out against a dark wall and keeps a rim of it.
    ...(luminance(palette.bg) > 0.5 ? { dark: { until: 165, color: ONE_DARK.bg } } : {}),
    eye: { x: 272, y: 37, radius: 58, gaze: { x: -0.95, y: 0.3 } },
    css: `.photo { position: absolute; top: 0; left: 0; }
.words { left: 716px; bottom: 82px; }
h1 { font-size: 158px; }
p { font-size: 50px; }`,
    body: `<img class="photo" alt="" src="photo.webp">
<div class="words"><p>why i built</p>${NAME}</div>`,
  });
