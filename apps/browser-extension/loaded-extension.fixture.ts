import { join } from 'node:path';

import { type BrowserContext, type CDPSession, expect, type Page } from '@playwright/test';

import { buildExtension } from './build';

/**
 * Builds the extension as it ships into `folder`, to load with the browser harness's
 * `test.use({ extension: folder })`. With `grantFixtureHost`, its manifest also grants loopback,
 * since headless Chromium can't approve the optional-host prompt; the production manifest never has
 * it.
 */
export const buildLoadedExtension = async (folder: string, grantFixtureHost: boolean) => {
  await buildExtension(folder);

  if (!grantFixtureHost) return;

  const path = join(folder, 'manifest.json');
  const manifest: unknown = await Bun.file(path).json();

  // Granted beside the optional hosts it asks for as it ships, which a changed manifest may not.
  if (
    !manifest ||
    typeof manifest !== 'object' ||
    'host_permissions' in manifest ||
    !('optional_host_permissions' in manifest)
  )
    throw new Error('The built manifest no longer asks for optional hosts alone.');

  await Bun.write(
    path,
    JSON.stringify({ ...manifest, host_permissions: ['http://127.0.0.1/*'] }, null, 2),
  );
};

/** The loaded extension's ID, as Chromium gave it, from its service worker's address. */
export const extensionId = async (context: BrowserContext) => {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));

  return new URL(worker.url()).host;
};

// The tab Chromium shows `page` in, which the toolbar's action is pressed on.
const tabOf = async (session: CDPSession, page: Page) => {
  const { targetInfos } = await session.send('Target.getTargets', { filter: [{ type: 'tab' }] });
  const tab = targetInfos.find((target) => target.url === page.url());

  if (!tab) throw new Error(`No tab shows ${page.url()}.`);

  return tab.targetId;
};

/**
 * Presses the extension's toolbar button on `source`, as a person does, which grants it activeTab
 * there, and returns the popup Chromium opens once it has rendered.
 */
export const pressAction = async (context: BrowserContext, source: Page) => {
  const browser = context.browser();

  if (!browser) throw new Error('Chromium has no browser to press the toolbar button in.');

  const id = await extensionId(context);
  const session = await browser.newBrowserCDPSession();
  // A popup starts out as a target Playwright passes over, as it isn't a tab, unless this is set.
  // Playwright reads it as targets attach and doesn't document it.
  const attachToOther = process.env.PW_CHROMIUM_ATTACH_TO_OTHER;

  process.env.PW_CHROMIUM_ATTACH_TO_OTHER = '1';

  try {
    const opened = context.waitForEvent('page');

    await source.bringToFront();
    await session.send('Extensions.triggerAction', { id, targetId: await tabOf(session, source) });

    const popup = await opened;

    await popup.waitForURL(`chrome-extension://${id}/popup.html`);
    await expect(popup.locator('main')).toBeAttached();

    return popup;
  } finally {
    await session.detach();

    if (attachToOther === undefined) delete process.env.PW_CHROMIUM_ATTACH_TO_OTHER;
    else process.env.PW_CHROMIUM_ATTACH_TO_OTHER = attachToOther;
  }
};
