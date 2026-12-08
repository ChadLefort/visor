import { backendCaughtUp } from '@visor/testing/browser/browser.fixture';

import { expect, test } from './extension-draft-page.fixture';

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
  expect(draft.receivers()).toEqual([]);
});

// oxlint-disable-next-line visor/comments -- happy-dom decodes no images
// The drafting rules are in ExtensionDraft.test.tsx; only Chrome decodes what a send carries.
test("a send carries each pick's screenshot as an image Chrome can draw", async ({
  page,
  openExtensionDraft,
}) => {
  const draft = await openExtensionDraft();

  await draft.ready();
  await page.locator('[data-seed]').click();
  await expect(page.locator('.composer .cm-content')).toHaveText('Keep my unsent draft.');
  await page.locator('.send-button').click();
  await expect.poll(() => page.evaluate('window.extensionDraft.sends.length')).toBe(1);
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
