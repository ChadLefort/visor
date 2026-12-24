import { EYE_DOT } from '@visor/brand/dither/still-eye';
import { stillEyePng } from '@visor/brand/dither/still-eye.node';
import { appIconPng, iconPng } from '@visor/brand/image.node';
import { mascotIconSvg } from '@visor/brand/svg';
import { autoTheme, readablePalette } from '@visor/shared/appearance/themes';
import { APP_ICON, NOTIFICATION_ICON, pwaIconPath } from '@visor/shared/navigation/web-shell';

import { securityHeaders } from '~/lib/http/response.server';
import { requestOrigin } from '~/server/auth/request-policy';

import { ICON_SIZES, manifest, serviceWorker } from './documents';
import { offlineCsp, offlineHtml } from './offline-page';
import { splashImages, splashPath } from './splash';

type Asset = { body: string | Uint8Array<ArrayBuffer>; type: string };

const assets = new Map<string, Asset>([
  ['/manifest.webmanifest', { body: JSON.stringify(manifest), type: 'application/manifest+json' }],
  ['/sw.js', { body: serviceWorker, type: 'text/javascript; charset=utf-8' }],
  ['/offline.html', { body: offlineHtml, type: 'text/html; charset=utf-8' }],
  ['/pwa/favicon.svg', { body: mascotIconSvg(), type: 'image/svg+xml' }],
  ...ICON_SIZES.map((size): [string, Asset] => [
    pwaIconPath(size),
    { body: iconPng(size), type: 'image/png' },
  ]),
]);

const splashes = new Map(splashImages.map((image) => [splashPath(image), image]));

const splashAsset = (path: string): Asset | undefined => {
  const image = splashes.get(path);

  if (!image) return;

  const asset = {
    body: stillEyePng({
      palette: readablePalette(autoTheme(image.scheme)),
      width: image.width,
      height: image.height,
      dot: EYE_DOT * image.ratio,
      filled: true,
    }),
    type: 'image/png',
  };

  assets.set(path, asset);

  return asset;
};

const notificationIcon = (path: string): Asset | undefined => {
  if (path !== NOTIFICATION_ICON) return;

  const asset = { body: appIconPng(512), type: 'image/png' };

  assets.set(path, asset);

  return asset;
};

export const pwaResponse = (request: Request, origin: string): Response | undefined => {
  const url = new URL(request.url);

  const asset =
    assets.get(url.pathname) ?? splashAsset(url.pathname) ?? notificationIcon(url.pathname);

  if (!asset) {
    return;
  }

  // Another instance's offline page loads this icon to see whether this one answers. It's public,
  // so it's the one asset any site may load.
  const probe = url.pathname === APP_ICON;

  const headers = new Headers({
    ...securityHeaders(),
    'Cache-Control': 'no-store',
    'Cross-Origin-Resource-Policy': probe ? 'cross-origin' : 'same-origin',
  });

  if (
    url.origin !== origin ||
    request.headers.get('host') !== new URL(origin).host ||
    (!probe &&
      ((request.headers.has('origin') && requestOrigin(request, origin) !== origin) ||
        request.headers.get('sec-fetch-site') === 'cross-site'))
  ) {
    return new Response('Cross-origin requests are not permitted.', { status: 403, headers });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    headers.set('Allow', 'GET, HEAD');

    return new Response('Method not allowed.', { status: 405, headers });
  }

  headers.set('Content-Type', asset.type);
  headers.set(
    'Content-Length',
    String(typeof asset.body === 'string' ? Buffer.byteLength(asset.body) : asset.body.byteLength),
  );

  if (url.pathname === '/offline.html') headers.set('Content-Security-Policy', offlineCsp);

  if (url.pathname === '/sw.js') {
    headers.set('Service-Worker-Allowed', '/');
  }

  return new Response(request.method === 'HEAD' ? null : asset.body, { headers });
};
