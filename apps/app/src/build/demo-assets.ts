import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { chromium } from '@playwright/test';
import type { Browser } from '@playwright/test';
import { $ } from 'bun';

import { withLook } from '../demo/chamber-site/look';
import { CHAMBER_GRID_FIX } from '../demo/script';
import { CHAMBERS_MOCKUP, createDemoRepository } from '../demo/workspace';

// Renders the demo's design mockup and its iPhone screen from the demo repository's chamber board.
// Run with `bun run --cwd apps/app demo:assets`; it needs ffmpeg with libx264.

const ASSETS = join(import.meta.dir, '../demo/assets');

const STACKED = '.chamber-grid{grid-template-columns:1fr}.chamber{min-height:132px}';

const phone = (page: string) => `<!doctype html><html><head><style>
body{margin:0;width:393px;height:852px;display:grid;grid-template-rows:54px 1fr 102px;background:#12171d;color:#fff;font:600 17px system-ui,-apple-system,sans-serif}
.status{display:flex;align-items:center;justify-content:space-between;padding:0 30px 0 44px}
.island{width:124px;height:36px;border-radius:18px;background:#000}
.icons{display:flex;gap:6px;align-items:center}
.signal{display:flex;gap:2px;align-items:flex-end}.signal i{width:3px;background:#fff;border-radius:1px}
.battery{width:24px;height:11px;border:1.5px solid #fff;border-radius:4px;padding:1px}.battery i{display:block;height:100%;background:#fff;border-radius:2px}
iframe{width:100%;height:100%;border:0}
.address{border-top:1px solid #252d37;background:#12171d;padding:10px 18px}
.address div{padding:12px;border-radius:14px;background:#232c36;text-align:center;font-weight:500}
</style></head><body>
<div class="status"><span>9:41</span><span class="island"></span><span class="icons"><span class="signal"><i style="height:4px"></i><i style="height:6px"></i><i style="height:8px"></i><i style="height:10px"></i></span><span class="battery"><i></i></span></span></div>
<iframe srcdoc="${Bun.escapeHTML(page)}"></iframe>
<div class="address"><div>test-chambers.aperture.example</div></div>
</body></html>`;

const render = async (
  browser: Browser,
  html: string,
  size: { width: number; height: number; scale: number },
  options: { path: string; type: 'png' | 'jpeg' },
) => {
  const page = await browser.newPage({
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.scale,
  });

  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ ...options, ...(options.type === 'jpeg' ? { quality: 85 } : {}) });
  await page.close();
};

const fixedBoard = async () => {
  const repository = await mkdtemp(join(tmpdir(), 'visor-demo-assets-'));

  try {
    await createDemoRepository(repository);

    const css = await Bun.file(join(repository, 'styles/site.css')).text();
    const html = await Bun.file(join(repository, 'chambers.html')).text();

    if (!css.includes(CHAMBER_GRID_FIX.oldText)) throw new Error('The grid fix no longer applies.');

    return withLook(html).replace(
      '<link rel="stylesheet" href="/styles/site.css" />',
      () => `<style>${css.replace(CHAMBER_GRID_FIX.oldText, CHAMBER_GRID_FIX.newText)}</style>`,
    );
  } finally {
    await rm(repository, { recursive: true, force: true });
  }
};

const board = await fixedBoard();
const browser = await chromium.launch();

try {
  await render(
    browser,
    board.replace('</head>', `<style>${STACKED}</style></head>`),
    { width: 360, height: 640, scale: 2 },
    { path: CHAMBERS_MOCKUP, type: 'png' },
  );

  const screen = join(ASSETS, 'phone-chambers.jpg');

  await render(
    browser,
    phone(board),
    { width: 393, height: 852, scale: 3 },
    { path: screen, type: 'jpeg' },
  );

  // One High profile keyframe in Annex B, at an even width the encoder takes. No B-frames: with
  // them the stream declares reordering, and a decoder holds its only frame for ones that never come.
  await $`ffmpeg -y -loglevel error -i ${screen} -vf crop=1178:2556:0:0 -frames:v 1 -c:v libx264 -profile:v high -bf 0 -pix_fmt yuvj420p -f h264 ${join(ASSETS, 'phone-chambers.h264')}`;
} finally {
  await browser.close();
}
