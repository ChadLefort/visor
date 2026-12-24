import { BUILT_IN_THEMES, readablePalette } from '@visor/shared/appearance/themes';

import { dotPaths } from '../src/dither/dot-paths';
import { looseAt } from '../src/dither/glow';
import { stillEye } from '../src/dither/still-eye.node';
import { iconPng, mascotIconPng } from '../src/image.node';
import { mascotIconSvg, mascotSvg } from '../src/svg';
import { APP_STORE_HEADER, appStoreHeaderHtml } from '../src/templates/app-store-header';
import { BANNER, bannerHtml, SHARE_CARD, shareCardHtml } from '../src/templates/banner';
import { coverHtml } from '../src/templates/cover';
import { DMG_BACKGROUND, dmgBackgroundHtml } from '../src/templates/dmg-background';
import { TEMPLATE_FONTS } from '../src/templates/fonts';
import {
  INTRO_FILES,
  introThumbnailHtml,
  THUMBNAIL,
  tourThumbnailHtml,
} from '../src/templates/thumbnails';
import type { Shot } from './rasterize';

export type Asset =
  { path: string; contents: () => string | Uint8Array } | { path: string; shot: () => Shot };

const HOME_ASSISTANT = 'apps/home-assistant/custom_components/visor/brand';

const LOOSE = { columns: 854, rows: 480 };

const json = (value: object) => `${JSON.stringify(value, undefined, 2)}\n`;

const looseDots = () => {
  const paths = dotPaths({ ...LOOSE, at: looseAt });

  return json({ ...LOOSE, paths });
};

export const ASSETS: Asset[] = [
  { path: 'packages/brand/src/dither/loose-dots.json', contents: looseDots },
  { path: 'packages/brand/src/dither/still-eye.json', contents: () => json(stillEye()) },
  {
    path: 'packages/brand/media/app-store-header.png',
    shot: () => ({
      html: appStoreHeaderHtml(),
      files: TEMPLATE_FONTS,
      ...APP_STORE_HEADER,
      scale: 2,
      type: 'png',
    }),
  },
  {
    path: 'apps/site/src/assets/images/banner@2x.png',
    shot: () => ({ html: bannerHtml(), files: TEMPLATE_FONTS, ...BANNER, scale: 2, type: 'png' }),
  },
  {
    path: 'apps/site/public/share-card.png',
    shot: () => ({
      html: shareCardHtml(),
      files: TEMPLATE_FONTS,
      ...SHARE_CARD,
      scale: 1,
      type: 'png',
    }),
  },
  {
    path: 'packages/brand/media/tour-thumbnail.jpg',
    shot: () => ({
      html: tourThumbnailHtml(),
      files: TEMPLATE_FONTS,
      ...THUMBNAIL,
      scale: 1,
      type: 'jpeg',
      quality: 92,
    }),
  },
  {
    path: 'packages/brand/media/intro-thumbnail.jpg',
    shot: () => ({
      html: introThumbnailHtml(),
      files: { ...TEMPLATE_FONTS, ...INTRO_FILES },
      ...THUMBNAIL,
      scale: 1,
      type: 'jpeg',
      quality: 92,
    }),
  },
  ...BUILT_IN_THEMES.flatMap((theme) =>
    Object.entries({ tour: tourThumbnailHtml, intro: introThumbnailHtml }).map(([video, html]) => ({
      path: `apps/site/src/media/thumbs/${video}-${theme.id}.webp`,
      shot: () => ({
        html: html(readablePalette(theme)),
        files: { ...TEMPLATE_FONTS, ...INTRO_FILES },
        ...THUMBNAIL,
        scale: 1,
        type: 'webp' as const,
        quality: 82,
      }),
    })),
  ),
  // The DMG window's background at 1x and 2x, which desktop/mac-release.ts puts in one TIFF.
  ...[1, 2].map((scale) => ({
    path: `apps/app/desktop/dmg-background${scale === 2 ? '@2x' : ''}.png`,
    shot: () => ({
      html: dmgBackgroundHtml(),
      files: TEMPLATE_FONTS,
      ...DMG_BACKGROUND,
      scale,
      type: 'png' as const,
    }),
  })),
  { path: 'apps/site/public/favicon.svg', contents: mascotIconSvg },
  { path: 'apps/site/public/apple-touch-icon.png', contents: () => iconPng(180) },
  { path: 'packages/design-system/components/Cover/preview.html', contents: coverHtml },
  { path: 'packages/design-system/assets/Logos/mascot-mark.svg', contents: mascotSvg },
  { path: 'packages/design-system/assets/Logos/mascot-icon.svg', contents: mascotIconSvg },
  { path: `${HOME_ASSISTANT}/icon.png`, contents: () => mascotIconPng(256) },
  { path: `${HOME_ASSISTANT}/icon@2x.png`, contents: () => mascotIconPng(512) },
  // The frame kiosk's launcher icon at each Android density, 48 dp square.
  ...Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 }).map(
    ([density, size]) => ({
      path: `apps/frame/android/res/mipmap-${density}/ic_launcher.png`,
      contents: () => mascotIconPng(size),
    }),
  ),
];
