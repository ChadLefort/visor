import { describe, expect, it } from 'bun:test';
import { inflateSync } from 'node:zlib';

import { appIconPng } from '@visor/brand/image.node';
import { LAUNCH_BACKGROUND } from '@visor/brand/palette';
import { autoTheme, channels, ONE_DARK, readablePalette } from '@visor/shared/appearance/themes';

import { manifest } from './documents';
import { offlineHtml } from './offline-page';
import { pwaResponse } from './routes.server';
import { splashLinks } from './splash';

const origin = 'https://visor.example';

const request = (path: string, init?: RequestInit) =>
  new Request(`${origin}${path}`, {
    ...init,
    headers: { host: 'visor.example', ...Object.fromEntries(new Headers(init?.headers)) },
  });

const response = (path: string, init?: RequestInit) => {
  const result = pwaResponse(request(path, init), origin);

  if (!result) {
    throw new Error('Missing PWA response.');
  }

  return result;
};

// oxlint-disable-next-line visor/comments -- mascotPng writes no PNG row filters
// An RGBA PNG's pixels as hex colours, rows of columns; mascotPng writes no row filters.
const pixels = (png: Buffer) => {
  const width = png.readUInt32BE(16);
  const rows = inflateSync(png.subarray(png.indexOf('IDAT') + 4, png.indexOf('IEND') - 8));

  return (x: number, y: number) =>
    `#${rows.subarray(y * (width * 4 + 1) + 1 + x * 4, y * (width * 4 + 1) + 4 + x * 4).toString('hex')}`;
};

const png = async (path: string) => Buffer.from(await response(path).arrayBuffer());

const manifestTests = () => {
  it('serves the manifest with same-origin identity, launch, scope and icons', async () => {
    const result = response('/manifest.webmanifest');

    expect(result.headers.get('content-type')).toBe('application/manifest+json');
    expect(await result.json()).toEqual(manifest);

    for (const path of [
      manifest.id,
      manifest.start_url,
      manifest.scope,
      ...manifest.icons.map((icon) => icon.src),
    ]) {
      expect(new URL(path, origin).origin).toBe(origin);
    }
  });

  it("keeps the sphere inside the maskable icons' central 80% circle, with only loose dots outside", async () => {
    const [shell] = channels(ONE_DARK.text);

    for (const size of [192, 512]) {
      const at = pixels(await png(`/pwa/icon-${size}.png`));
      const outside = [];

      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const away = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2);
          const [red = 0] = channels(at(x, y));

          if (away > size * 0.4 && red > (shell ?? 0) / 2) outside.push([x, y]);
        }
      }

      expect(outside).toEqual([]);
      expect(at(0, 0)).toBe(ONE_DARK.bg);
    }
  });
};

const iconAndSplashTests = () => {
  it('serves the icons as PNGs through SSR routes, including the Apple icon and the favicon', async () => {
    for (const size of [180, 192, 512]) {
      const result = response(`/pwa/icon-${size}.png`);
      const bytes = Buffer.from(await result.arrayBuffer());

      expect(result.headers.get('content-type')).toBe('image/png');
      expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect(bytes.readUInt32BE(16)).toBe(size);
      expect(bytes.readUInt32BE(20)).toBe(size);
      expect(result.headers.get('content-length')).toBe(String(bytes.length));
    }
  });

  it('serves a launch image for every screen the page names, and only those', async () => {
    for (const link of splashLinks) {
      const [width, height] = (/(\d+)x(\d+)\.png$/.exec(link.href) ?? []).slice(1).map(Number);
      const result = response(link.href);
      const bytes = Buffer.from(await result.arrayBuffer());

      expect(link.media).toContain('-webkit-device-pixel-ratio');
      expect(result.headers.get('content-type')).toBe('image/png');
      expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([width, height]);
    }

    expect(pwaResponse(request('/pwa/splash-dark-100x100.png'), origin)).toBeUndefined();
  });

  it('draws the launch image as the eye alone in the middle, where the intro has it', async () => {
    // oxlint-disable-next-line visor/comments -- the iPhone 17's screen
    // The iPhone 17: 402 by 874 points at three pixels to a point.
    const at = pixels(await png('/pwa/splash-dark-1206x2622.png'));

    for (const [x, y] of [
      [0, 0],
      [603 - 211, 1311],
      [603, 1311 + 211],
      [1205, 2621],
    ] as const) {
      expect(at(x, y)).toBe(LAUNCH_BACKGROUND);
    }

    const middle = Array.from({ length: 420 }, (_, x) => at(603 - 210 + x, 1311));

    expect(middle).toContain(ONE_DARK.accent);
    expect(middle).toContain(ONE_DARK.text);
  });

  it('draws the launch image in GitHub Light for a phone in the light scheme', async () => {
    const { palette } = autoTheme('light');
    const at = pixels(await png('/pwa/splash-light-1206x2622.png'));
    const middle = Array.from({ length: 420 }, (_, x) => at(603 - 210 + x, 1311));

    expect(at(0, 0)).toBe(palette.bg);
    expect(middle).toContain(readablePalette(autoTheme('light')).accent);
    expect(middle).not.toContain(ONE_DARK.accent);
  });

  it('gives notifications the app icon', async () => {
    const result = response('/pwa/notification-icon.png');

    expect(result.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await result.arrayBuffer())).toEqual(Buffer.from(appIconPng(512)));
  });

  it('serves the favicon as the mascot on its tile', async () => {
    const result = response('/pwa/favicon.svg');

    expect(result.headers.get('content-type')).toBe('image/svg+xml');
    expect(await result.text()).toContain(`fill="${ONE_DARK.accent}"`);
  });
};

const headerAndOriginTests = () => {
  it('lets another instance load only the public icon, to see whether this one answers', () => {
    const headers = { 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'image' };
    const icon = response('/pwa/icon-192.png', { headers });

    expect(icon.status).toBe(200);
    expect(icon.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    expect(response('/manifest.webmanifest', { headers }).status).toBe(403);
    expect(response('/offline.html', { headers }).status).toBe(403);
  });

  it('serves safe update headers, HEAD, offline help and method refusal', async () => {
    for (const path of ['/manifest.webmanifest', '/sw.js', '/offline.html', '/pwa/icon-192.png']) {
      const get = response(path);
      const head = response(path, { method: 'HEAD' });

      expect(get.headers.get('cache-control')).toBe('no-store');
      expect(get.headers.get('x-content-type-options')).toBe('nosniff');
      expect(get.headers.get('cross-origin-resource-policy')).toBe(
        path === '/pwa/icon-192.png' ? 'cross-origin' : 'same-origin',
      );
      expect(head.headers.get('content-length')).toBe(get.headers.get('content-length'));
      expect(await head.text()).toBe('');
      expect(response(path, { method: 'POST' }).status).toBe(405);
    }

    expect(response('/sw.js').headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(response('/sw.js').headers.get('service-worker-allowed')).toBe('/');
    expect(await response('/offline.html').text()).toBe(offlineHtml);
    expect(offlineHtml).toContain('backend is running');
    expect(offlineHtml).toContain('cannot confirm whether an action completed');
    expect(pwaResponse(request('/api/tickets'), origin)).toBeUndefined();
    expect(pwaResponse(request('/pwa/missing.png'), origin)).toBeUndefined();
  });

  it('refuses foreign URL origins, Host, Origin and cross-site requests', () => {
    expect(
      pwaResponse(
        new Request('https://foreign.example/sw.js', { headers: { host: 'visor.example' } }),
        origin,
      )?.status,
    ).toBe(403);

    const foreignHeaders: Record<string, string>[] = [
      { host: 'foreign.example' },
      { origin: 'https://foreign.example' },
      { 'sec-fetch-site': 'cross-site' },
    ];

    for (const headers of foreignHeaders) {
      expect(response('/sw.js', { headers }).status).toBe(403);
    }
  });
};

describe('public PWA responses', () => {
  manifestTests();
  iconAndSplashTests();
  headerAndOriginTests();
});
