import { LAUNCH_BACKGROUND } from '@visor/brand/palette';

import { edgeBackground, PHONE_TAB } from './theme-color';

// iOS shows a launch image only when one matches the device exactly, so each screen gets its own.
// Sizes are CSS pixels and the pixel ratio; iPads also open sideways.
const PHONES = [
  [440, 956, 3],
  [420, 912, 3],
  [402, 874, 3],
  [430, 932, 3],
  [393, 852, 3],
  [428, 926, 3],
  [390, 844, 3],
  [375, 812, 3],
  [414, 896, 3],
  [414, 896, 2],
  [414, 736, 3],
  [375, 667, 2],
  [320, 568, 2],
] as const;

const TABLETS = [
  [1032, 1376, 2],
  [1024, 1366, 2],
  [834, 1210, 2],
  [834, 1194, 2],
  [820, 1180, 2],
  [834, 1112, 2],
  [810, 1080, 2],
  [744, 1133, 2],
  [768, 1024, 2],
] as const;

type Screen = { width: number; height: number; ratio: number; landscape: boolean };

const screens: Screen[] = [
  ...[...PHONES, ...TABLETS].map(([width, height, ratio]) => ({
    width,
    height,
    ratio,
    landscape: false,
  })),
  ...TABLETS.map(([width, height, ratio]) => ({ width, height, ratio, landscape: true })),
];

const imageSize = ({ width, height, ratio, landscape }: Screen) =>
  landscape ? [height * ratio, width * ratio] : [width * ratio, height * ratio];

export const splashPath = (width: number, height: number) => `/pwa/splash-${width}x${height}.png`;

/** Every launch image size, in device pixels. */
export const splashImages = screens.map((screen) => {
  const [width, height] = imageSize(screen);

  return { width, height };
});

export const splashLinks = screens.map((screen) => {
  const [width, height] = imageSize(screen);

  return {
    rel: 'apple-touch-startup-image',
    href: splashPath(width, height),
    media: `(device-width: ${screen.width}px) and (device-height: ${screen.height}px) and (-webkit-device-pixel-ratio: ${screen.ratio}) and (orientation: ${screen.landscape ? 'landscape' : 'portrait'})`,
  };
});

// Until the stylesheets arrive, the page is the launch image's colour, so iOS fades from one to the
// other without a white frame, or in a phone's browser tab the colour the app's edges take. It has
// no specificity, so the app's own background takes over.
export const splashStyle = `:where(html){background:${LAUNCH_BACKGROUND};color-scheme:dark}@media ${PHONE_TAB}{:where(html){background:${edgeBackground}}}`;
