import { sentinelIconPng } from '../src/image.node';
import { sentinelIconSvg, sentinelSvg } from '../src/svg';
import { APP_STORE_HEADER, appStoreHeaderHtml } from '../src/templates/app-store-header';
import { BANNER, bannerHtml, SHARE_CARD, shareCardHtml } from '../src/templates/banner';
import { coverHtml } from '../src/templates/cover';
import { DMG_BACKGROUND, dmgBackgroundHtml } from '../src/templates/dmg-background';
import { TEMPLATE_FONTS } from '../src/templates/fonts';
import { THUMBNAIL, THUMBNAIL_FILES, tourThumbnailHtml } from '../src/templates/tour-thumbnail';
import type { Shot } from './rasterize';

/**
 * A committed brand file, by its path in the repository: written straight from code, or photographed
 * from an HTML template in Chromium.
 */
export type Asset =
  { path: string; contents: () => string | Uint8Array } | { path: string; shot: () => Shot };

const HOME_ASSISTANT = 'apps/home-assistant/custom_components/visor/brand';

export const ASSETS: Asset[] = [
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
      files: { ...TEMPLATE_FONTS, ...THUMBNAIL_FILES },
      ...THUMBNAIL,
      scale: 1,
      type: 'jpeg',
      quality: 85,
    }),
  },
  // The DMG window's background at 1x and 2x, which desktop/release.ts puts in one TIFF.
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
  { path: 'apps/site/public/favicon.svg', contents: sentinelIconSvg },
  { path: 'packages/design-system/components/Cover/preview.html', contents: coverHtml },
  { path: 'packages/design-system/assets/Logos/sentinel-mark.svg', contents: sentinelSvg },
  { path: 'packages/design-system/assets/Logos/sentinel-icon.svg', contents: sentinelIconSvg },
  { path: `${HOME_ASSISTANT}/icon.png`, contents: () => sentinelIconPng(256) },
  { path: `${HOME_ASSISTANT}/icon@2x.png`, contents: () => sentinelIconPng(512) },
  // The frame kiosk's launcher icon at each Android density, 48 dp square.
  ...Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 }).map(
    ([density, size]) => ({
      path: `apps/frame/android/res/mipmap-${density}/ic_launcher.png`,
      contents: () => sentinelIconPng(size),
    }),
  ),
];
