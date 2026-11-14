import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Page } from '@playwright/test';

import {
  buildLoadedExtension,
  extensionId,
  pressAction,
} from '../../../../../browser-extension/loaded-extension.fixture';
import { expect, type ExtensionDraft, test as base } from './extension-draft-page.fixture';

// The page the extension captures from, served apart from Visor and reached as `localhost`, so
// only the toolbar's activeTab grant reaches it, never the fixture's loopback host permission.
const SOURCE = `<!doctype html><title>Local capture source</title>
<style>
  html, body { margin: 0; background: rgb(17, 34, 51); }
  h1 { margin: 24px; color: white; font: 24px sans-serif; }
  #pick-me {
    position: absolute; left: 120px; top: 160px;
    width: 180px; height: 80px; box-sizing: border-box;
    border: 0; border-left: 8px solid rgb(240, 80, 40); border-radius: 0;
    padding: 0; background: rgb(32, 160, 96); color: white; font: 16px sans-serif;
  }
</style>
<h1>Local capture source</h1><button id="pick-me">Capture this button</button>`;

const startSource = () => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) =>
      new URL(request.url).pathname === '/source'
        ? new Response(SOURCE, { headers: { 'content-type': 'text/html' } })
        : new Response('Not found', { status: 404 }),
  });

  const url = new URL('/source?secret=not-for-import#private', server.url);

  url.hostname = 'localhost';

  return { server, url: url.href };
};

export type Loaded = {
  /** The extension's real backend routes, which the desktop window and the extension both reach. */
  draft: ExtensionDraft;
  /** The extension's ID, as Chrome gave it. */
  id: string;
  source: Page;
  sourceUrl: string;
  /** The popup open on `source`, ready for a connection code. */
  popup: Page;
  /** Presses the toolbar button on `source` again and returns its popup. */
  openPopup: () => Promise<Page>;
};

/**
 * The browser test for the real extension, built as it ships and loaded in Playwright's Chromium,
 * beside a desktop window (`page`) on the extension's real backend routes. `grantFixtureHost`
 * pregrants loopback, where Visor's fixture backend runs. `loaded` opens the desktop window with a
 * seeded draft, a capture source and the extension's popup on it.
 */
export const test = base.extend<
  { grantFixtureHost: boolean; loaded: Loaded },
  { extensionBuilds: (grantFixtureHost: boolean) => string; sourceUrl: string }
>({
  grantFixtureHost: [false, { option: true }],
  extensionBuilds: [
    async ({}, use) => {
      const root = await mkdtemp(join(tmpdir(), 'visor-loaded-extension-'));

      try {
        const production = join(root, 'production');
        const granted = join(root, 'granted');

        await Promise.all([
          buildLoadedExtension(production, false),
          buildLoadedExtension(granted, true),
        ]);
        await use((grant) => (grant ? granted : production));
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
    // Both builds, once a worker, apart from any one test's time.
    { scope: 'worker', timeout: 60_000 },
  ],
  sourceUrl: [
    async ({}, use) => {
      const { server, url } = startSource();

      await use(url);
      await server.stop(true);
    },
    { scope: 'worker' },
  ],
  extension: async ({ grantFixtureHost, extensionBuilds }, use) =>
    use(extensionBuilds(grantFixtureHost)),
  loaded: async ({ context, page, openExtensionDraft, sourceUrl }, use) => {
    const draft = await openExtensionDraft();

    // The desktop window listens once the extension below pairs.
    await page.locator('[data-seed]').click();

    const id = await extensionId(context);
    const source = await context.newPage();
    // captureVisibleTab draws what Chromium's window shows, so the source lays out at the window's
    // own size rather than an emulated viewport the capture would disagree with.
    const emulation = await context.newCDPSession(source);

    await emulation.send('Emulation.clearDeviceMetricsOverride');
    await emulation.detach();
    await source.goto(sourceUrl);

    const openPopup = () => pressAction(context, source);
    const popup = await openPopup();

    await expect(popup.locator('input[name="code"]')).toBeEnabled();
    await use({ draft, id, source, sourceUrl, popup, openPopup });
  },
});

export { expect };
