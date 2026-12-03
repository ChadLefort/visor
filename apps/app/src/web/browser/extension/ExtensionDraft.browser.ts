import type { Page } from '@playwright/test';
import { backendCaughtUp } from '@visor/testing/browser/browser.fixture';

import { expect, test } from './extension-draft-page.fixture';
import { extensionPick } from './extension-draft.fixture';

// A framed page is a page runtime of its own, which only a real browser has.
test('ordinary web pages and linked PWA frames never register as desktop receivers', async ({
  page,
  openExtensionDraft,
}) => {
  const draft = await openExtensionDraft({ desktop: false });

  await page.evaluate(`
    const frame = document.createElement('iframe');
    frame.src = '/?desktop=false';
    document.body.append(frame);
  `);
  await expect(page.frameLocator('iframe').locator('.composer .cm-content')).toBeAttached();
  await page.evaluate(
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
  );
  expect(
    await page.evaluate(
      "document.querySelector('iframe').contentWindow.parent !== document.querySelector('iframe').contentWindow",
    ),
  ).toBe(true);
  expect(
    await page.evaluate(
      "[window, document.querySelector('iframe').contentWindow].map(view => ({ desktop: Boolean(view.visorDesktop), registered: view.extensionDraft.requests.some(path => path.endsWith('/receiver/register')) }))",
    ),
  ).toEqual([
    { desktop: false, registered: false },
    { desktop: false, registered: false },
  ]);
  await backendCaughtUp(page);
  expect(draft.service.inbox.receivers()).toEqual([]);
});

const chips = (page: Page) => page.locator('.composer .pick-chip-open');

// A send draws each pick's screenshot on Chrome's canvas; ExtensionDraft.test.tsx covers the rest.
test('a capture arriving during an explicit send remains unsent after the older send completes', async ({
  page,
  openExtensionDraft,
}) => {
  const draft = await openExtensionDraft();

  await draft.ready();
  await page.locator('[data-seed]').click();
  await expect(page.locator('.composer .cm-content')).toHaveText('Keep my unsent draft.');
  await page.locator('.send-button').click();
  await expect.poll(() => page.evaluate('window.extensionDraft.sends.length')).toBe(1);
  expect((await draft.deliver(extensionPick('while-sending'))).ok).toBe(true);
  await expect(chips(page)).toHaveText(['Page · existing.example', 'Page · while-sending.example']);
  await page.evaluate('window.extensionDraft.completeSend()');
  await expect(chips(page)).toHaveText(['Page · while-sending.example']);
  expect(
    await page.evaluate(`Promise.all(window.extensionDraft.sends.map(async message => {
      const [image] = message.images;
      const drawn = new Image();
      drawn.src = 'data:' + image.mimeType + ';base64,' + image.data;
      await drawn.decode();
      return {
        content: message.content,
        images: message.images.length,
        drawn: [drawn.naturalWidth, drawn.naturalHeight],
      };
    }))`),
  ).toEqual([
    {
      content: expect.stringContaining('https://existing.example/'),
      images: 1,
      drawn: [1, 1],
    },
  ]);
});
