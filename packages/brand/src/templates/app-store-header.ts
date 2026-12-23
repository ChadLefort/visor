import { NAME_AND_TAGLINE, sentinelPage } from './sentinel-page';

/**
 * Apple App Store Connect Universal Creative Asset at 1x. Rendered at scale 2 for the 5244 by 2950
 * PNG that fills both the Product Page Header and Search Results slots.
 */
export const APP_STORE_HEADER = { width: 2622, height: 1475 };

const DOT = 3;

/**
 * Apple's art safe area at 1x (1402 by 962 at x=1921, y=660 in the 2x PNG). Key artwork stays
 * inside this box so iPhone portrait crops and lower title overlays never clip it.
 */
const SAFE = { left: 960.5, top: 330, width: 701, height: 481 };

const EYE = 134;

export const appStoreHeaderHtml = () =>
  sentinelPage({
    size: APP_STORE_HEADER,
    dot: DOT,
    eye: {
      x: (SAFE.left + SAFE.width / 2) / DOT,
      y: (SAFE.top + EYE) / DOT,
      radius: EYE / DOT,
      gaze: { x: 0, y: 0 },
    },
    css: `.words {
  left: ${SAFE.left}px;
  bottom: ${APP_STORE_HEADER.height - SAFE.top - SAFE.height}px;
  width: ${SAFE.width}px;
  text-align: center;
}
h1 { font-size: 116px; text-indent: 0.08em; }
.tag { justify-content: center; margin-top: 0.2em; font-size: 27px; }`,
    body: `<div class="words">${NAME_AND_TAGLINE}</div>`,
  });
