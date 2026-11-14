import { join } from 'node:path';

import { chromium } from 'playwright';

/** A page to photograph: its HTML, the files it loads by URL, and the picture to take. */
export type Shot = {
  html: string;
  /** Repository paths by the relative URL the page loads them from. */
  files: Record<string, string>;
  width: number;
  height: number;
  scale: number;
  type: 'png' | 'jpeg';
  quality?: number;
};

// The page loads from a made-up origin so its relative URLs reach the repository files it names.
const ORIGIN = 'https://brand.invalid/';

/**
 * Renders each shot in Playwright's own Chromium, pinned with Playwright, so the fonts and pixels
 * don't depend on the Chrome a machine has installed.
 */
export const rasterize = async (root: string, shots: Shot[]) => {
  const browser = await chromium.launch();

  try {
    const images: Uint8Array[] = [];

    for (const shot of shots) {
      const page = await browser.newPage({
        viewport: { width: shot.width, height: shot.height },
        deviceScaleFactor: shot.scale,
      });

      await page.route(`${ORIGIN}**`, async (route) => {
        const path = route.request().url().slice(ORIGIN.length);
        const file = path === '' ? undefined : shot.files[path];

        if (path === '')
          await route.fulfill({ body: shot.html, contentType: 'text/html; charset=utf-8' });
        else if (file) await route.fulfill({ path: join(root, file) });
        else await route.abort();
      });

      await page.goto(ORIGIN);
      await page.evaluate(() => document.fonts.ready);

      images.push(
        await page.screenshot({
          type: shot.type,
          ...(shot.type === 'jpeg' ? { quality: shot.quality ?? 85 } : {}),
          animations: 'disabled',
        }),
      );

      await page.close();
    }

    return images;
  } finally {
    await browser.close();
  }
};
