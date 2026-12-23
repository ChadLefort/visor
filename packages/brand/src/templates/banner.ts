import { NAME_AND_TAGLINE, sentinelPage } from './sentinel-page';

export const BANNER = { width: 1600, height: 480 };

export const SHARE_CARD = { width: 1200, height: 630 };

export const bannerHtml = () =>
  sentinelPage({
    size: BANNER,
    eye: { x: 331, y: 56, radius: 84, gaze: { x: -0.6, y: 0.2 } },
    css: `.words { left: 88px; top: 104px; }
h1 { font-size: 176px; }
.tag { font-size: 36px; }`,
    body: `<div class="words">${NAME_AND_TAGLINE}</div>`,
  });

export const shareCardHtml = () =>
  sentinelPage({
    size: SHARE_CARD,
    eye: { x: 259, y: 48, radius: 74, gaze: { x: -0.5, y: 0.45 } },
    css: `.words { left: 64px; bottom: 68px; }
h1 { font-size: 180px; }
.tag { font-size: 34px; }`,
    body: `<div class="words">${NAME_AND_TAGLINE}</div>`,
  });
