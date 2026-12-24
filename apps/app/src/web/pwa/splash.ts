import { autoTheme } from '@visor/shared/appearance/themes';
import type { Scheme } from '@visor/shared/appearance/themes';
import { SYSTEM_LIGHT } from '@visor/ui/themes/system-scheme';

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

const SCHEMES = ['dark', 'light'] as const satisfies Scheme[];

type SplashImage = { width: number; height: number; ratio: number; scheme: Scheme };

export const splashPath = ({ width, height, scheme }: Omit<SplashImage, 'ratio'>) =>
  `/pwa/splash-${scheme}-${width}x${height}.png`;

const splashes = SCHEMES.flatMap((scheme) =>
  screens.map((screen) => {
    const [width, height] = imageSize(screen);

    return { screen, image: { width, height, ratio: screen.ratio, scheme } };
  }),
);

export const splashImages: SplashImage[] = splashes.map(({ image }) => image);

export const splashLinks = splashes.map(({ screen, image }) => ({
  rel: 'apple-touch-startup-image',
  href: splashPath(image),
  media: `(device-width: ${screen.width}px) and (device-height: ${screen.height}px) and (-webkit-device-pixel-ratio: ${screen.ratio}) and (orientation: ${screen.landscape ? 'landscape' : 'portrait'}) and (prefers-color-scheme: ${image.scheme})`,
}));

const launchIn = (scheme: Scheme) =>
  `:where(html){background:var(--bg-solid,${autoTheme(scheme).palette.bg});color-scheme:${scheme}}`;

// Until the stylesheets arrive, the page is the launch image's colour, so iOS fades from one to the
// other without a white frame, or in a phone's browser tab the colour the app's edges take. It has
// no specificity, so the app's own background takes over.
export const splashStyle = `${launchIn('dark')}@media ${SYSTEM_LIGHT}{${launchIn('light')}}@media ${PHONE_TAB}{:where(html){background:${edgeBackground}}}`;
