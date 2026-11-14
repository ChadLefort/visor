import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type Browser, chromium } from '@playwright/test';
import { $ } from 'bun';

import { CHAMBER_GRID_FIX } from '../demo/script';
import { CHAMBERS_MOCKUP, createDemoRepository } from '../demo/workspace';

// Renders the demo's design mockup and its iPhone screen from the demo repository's chamber board.
// Run with `bun run --cwd apps/app demo:assets`; it needs ffmpeg with libx264.

const ASSETS = join(import.meta.dir, '../demo/assets');

// A wireframe of the board at 360px, as design would hand it over: one column, the chamber in test
// first and chamber 09 in red.
const MOCKUP = `<!doctype html><html><head><style>
body{margin:0;width:360px;height:640px;background:#f4f6fb;font:0/0 a}
.bar{display:block;border-radius:2px}
header{display:flex;justify-content:space-between;align-items:center;height:56px;padding:0 24px;background:#fff;border-bottom:1px solid #d9dee8}
main{display:grid;gap:16px;padding:28px 24px}
.card{display:grid;gap:12px;padding:18px 20px;background:#fff;border:1px solid #d9dee8}
.testing{border:2px solid #2f6fde}.missing{border:2px solid #d1242f}
.ink{background:#1c2230}.muted{background:#a0a8b8}.brand{background:#2f6fde}.alert{background:#d1242f}
</style></head><body>
<header><i class="bar ink" style="width:56px;height:16px"></i><i class="bar muted" style="width:80px;height:8px"></i></header>
<main>
<div style="display:grid;gap:12px"><i class="bar ink" style="width:180px;height:22px"></i><i class="bar muted" style="width:220px;height:8px"></i></div>
${[
  ['testing', 'brand'],
  ['', 'muted'],
  ['', 'muted'],
  ['missing', 'alert'],
]
  .map(
    ([card, state]) =>
      `<div class="card ${card}"><i class="bar ink" style="width:96px;height:12px"></i><i class="bar ${state}" style="width:72px;height:10px"></i><i class="bar muted" style="width:160px;height:6px"></i></div>`,
  )
  .join('')}
</main></body></html>`;

// Safari on an iPhone 17 around the page: the status bar, then the page, then the address bar.
const phone = (page: string) => `<!doctype html><html><head><style>
body{margin:0;width:393px;height:852px;display:grid;grid-template-rows:54px 1fr 102px;background:#fff;font:600 17px system-ui,-apple-system,sans-serif}
.status{display:flex;align-items:center;justify-content:space-between;padding:0 30px 0 44px}
.island{width:124px;height:36px;border-radius:18px;background:#000}
.icons{display:flex;gap:6px;align-items:center}
.signal{display:flex;gap:2px;align-items:flex-end}.signal i{width:3px;background:#000;border-radius:1px}
.battery{width:24px;height:11px;border:1.5px solid #000;border-radius:4px;padding:1px}.battery i{display:block;height:100%;background:#000;border-radius:2px}
iframe{width:100%;height:100%;border:0}
.address{border-top:1px solid #d9dee8;background:#f2f2f7;padding:10px 18px}
.address div{padding:12px;border-radius:14px;background:#fff;text-align:center;font-weight:500;box-shadow:0 1px 4px #0000001a}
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
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.scale,
  });

  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ ...options, ...(options.type === 'jpeg' ? { quality: 85 } : {}) });
  await page.close();
};

// The board after TEST-436, with its stylesheet inlined so the frame needs no server.
const fixedBoard = async () => {
  const repository = await mkdtemp(join(tmpdir(), 'visor-demo-assets-'));

  try {
    await createDemoRepository(repository);

    const css = await Bun.file(join(repository, 'styles/site.css')).text();
    const html = await Bun.file(join(repository, 'chambers.html')).text();

    if (!css.includes(CHAMBER_GRID_FIX.oldText)) throw new Error('The grid fix no longer applies.');

    return html.replace(
      '<link rel="stylesheet" href="/styles/site.css" />',
      `<style>${css.replace(CHAMBER_GRID_FIX.oldText, CHAMBER_GRID_FIX.newText)}</style>`,
    );
  } finally {
    await rm(repository, { recursive: true, force: true });
  }
};

const browser = await chromium.launch();

try {
  await render(
    browser,
    MOCKUP,
    { width: 360, height: 640, scale: 1 },
    { path: CHAMBERS_MOCKUP, type: 'png' },
  );

  const screen = join(ASSETS, 'phone-chambers.jpg');

  await render(
    browser,
    phone(await fixedBoard()),
    { width: 393, height: 852, scale: 3 },
    { path: screen, type: 'jpeg' },
  );

  // One High profile keyframe in Annex B, at an even width the encoder takes. No B-frames: with
  // them the stream declares reordering, and a decoder holds its only frame for ones that never come.
  await $`ffmpeg -y -loglevel error -i ${screen} -vf crop=1178:2556:0:0 -frames:v 1 -c:v libx264 -profile:v high -bf 0 -pix_fmt yuvj420p -f h264 ${join(ASSETS, 'phone-chambers.h264')}`;
} finally {
  await browser.close();
}
