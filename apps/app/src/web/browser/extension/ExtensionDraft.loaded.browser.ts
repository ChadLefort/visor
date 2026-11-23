/// <reference types="chrome" />

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { BrowserContext, Page } from '@playwright/test';
import { EXTENSION_DELIVERY_ERRORS, ExtensionPickSchema } from '@visor/shared/browser-extension';

import { PopupResponseSchema } from '../../../../../browser-extension/src/popup-protocol';
import { expect, type Loaded, test } from './loaded-extension.fixture';

const button = (page: Page, label: string) =>
  page.getByRole('button', { name: label, exact: true });

const clickButton = async (page: Page, label: string) => {
  await expect(button(page, label)).toBeEnabled();
  await button(page, label).click();
};

const chips = (desktop: Page) => desktop.locator('.composer .pick-chip-open').allTextContents();

const count = (desktop: Page, expected: number) =>
  expect(desktop.locator('.composer .pick-chip')).toHaveCount(expected);

const picks = (desktop: Page, read: string) =>
  desktop.evaluate(`window.extensionDraft.picks('chat-extension')${read}`);

const captureAdded = (popup: Page) =>
  expect(popup.locator('body')).toContainText('Capture added to draft.');

// Chrome allows an extension two captureVisibleTab calls a second, and nothing on a page says when
// that second is up, so a capture right after another waits it out.
const captureQuota = () => new Promise((resolve) => setTimeout(resolve, 550));

/**
 * After each test: the desktop window asked nothing outside the extension's routes, and Chrome shows
 * no page but the source, the extension's own and that one desktop window, so no Visor tab opened.
 */
const finished = async (context: BrowserContext, desktop: Page, { sourceUrl }: Loaded) => {
  expect(
    await desktop.evaluate(
      `window.extensionDraft.requests.filter(path => !path.endsWith('/models') && !path.startsWith('/api/browser-extension/'))`,
    ),
  ).toEqual([]);

  const session = await context.browser()?.newBrowserCDPSession();

  if (!session) throw new Error('No browser to list pages in.');

  const { targetInfos } = await session.send('Target.getTargets', { filter: [{ type: 'page' }] });

  await session.detach();

  const visor = new URL(desktop.url()).origin;
  const urls = targetInfos.map((target) => target.url);

  expect(urls.filter((url) => url.startsWith(visor))).toEqual([desktop.url()]);
  expect(
    urls
      .filter((url) => !url.startsWith(visor))
      .every(
        (url) =>
          url === 'about:blank' ||
          url.startsWith('chrome-extension://') ||
          url.startsWith(new URL(sourceUrl).origin),
      ),
  ).toBe(true);
};

const loadedTest = (name: string, run: (desktop: Page, loaded: Loaded) => Promise<void>) =>
  test(name, async ({ context, page, loaded }) => {
    await run(page, loaded);
    await finished(context, page, loaded);
  });

const connect = async ({ draft, popup }: Loaded, connectionCode?: string) => {
  const code = connectionCode ?? (await draft.issueCode());
  const input = popup.locator('input[name="code"]');

  await expect(input).toHaveAttribute('type', 'password');
  await input.pressSequentially(code);
  await clickButton(popup, 'Connect');

  const conversation = popup.locator('input[type="radio"][value="chat-extension"]');

  await expect(conversation).toBeAttached();
  await expect(popup.locator('[aria-label="Capture destination"]')).toContainText('Fixture Visor');
  // The radio itself is hidden under its row, which takes the click.
  await popup.locator('.conversation-choice', { has: conversation }).click();
  await clickButton(popup, 'Use conversation');
  await expect(popup.locator('[aria-label="Connected conversation"]')).toBeAttached();
};

const inspectCapture = async (desktop: Page, { source }: Loaded) => {
  const capture = ExtensionPickSchema.parse(await picks(desktop, '.at(-1).pick'));

  const png = await source.evaluate(async (data) => {
    const image = new Image();

    image.src = `data:image/png;base64,${data}`;
    await image.decode();

    const canvas = document.createElement('canvas');

    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;

    const context = canvas.getContext('2d');
    const button = document.querySelector('#pick-me');

    if (!context || !button)
      throw new Error('Capture inspection needs a canvas and source button.');

    context.drawImage(image, 0, 0);

    const pixel = (x: number, y: number) =>
      Array.from(
        context.getImageData(Math.floor(x * canvas.width), Math.floor(y * canvas.height), 1, 1)
          .data,
      );

    const box = button.getBoundingClientRect();

    return {
      width: canvas.width,
      height: canvas.height,
      edge: pixel(0.01, 0.1),
      surface: pixel(0.75, 0.25),
      pageButton: pixel(
        (box.x + box.width * 0.75) / innerWidth,
        (box.y + box.height * 0.25) / innerHeight,
      ),
      source: {
        width: innerWidth,
        height: innerHeight,
        density: devicePixelRatio,
        box: { x: box.x, y: box.y, width: box.width, height: box.height },
      },
    };
  }, capture.image);

  return { capture, png };
};

const pick = async (
  desktop: Page,
  loaded: Loaded,
  popup: Page,
  keyboard: boolean,
  expected: number,
  scale: number,
) => {
  const { source } = loaded;

  await captureQuota();
  await clickButton(popup, 'Pick element');
  await expect.poll(() => popup.isClosed()).toBe(true);
  await expect(
    source.locator('[role="dialog"][aria-label^="Choose an element for Visor"]'),
  ).toBeAttached();

  if (keyboard) {
    await source.keyboard.press('Tab');
    await source.keyboard.press('Enter');
  } else {
    // The picker's overlay takes the pointer over the whole page, so this clicks where it shows.
    const box = await source.locator('#pick-me').boundingBox();

    if (!box) throw new Error('The source button has no box.');

    await source.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }

  await count(desktop, expected);
  expect(
    await desktop.evaluate(`(() => {
    const { kind, url, title, element, box } = window.extensionDraft.picks('chat-extension').at(-1).pick;
    return { kind, url, title, element, box };
  })()`),
  ).toMatchObject({
    kind: 'element',
    url: new URL('/source', loaded.sourceUrl).href,
    title: 'Local capture source',
    element: {
      selector: expect.stringContaining('button:nth-of-type(1)'),
      html: '<button>Capture this button</button>',
      text: 'Capture this button',
      styles: { color: expect.any(String) },
    },
    box: { width: expect.any(Number), height: expect.any(Number) },
  });

  const { capture, png } = await inspectCapture(desktop, loaded);
  const { width, height } = png.source.box;

  expect(capture.size).toEqual({ width, height });
  expect(capture.box).toEqual({ x: 0, y: 0, width, height });
  expect(png.width).toBe(width * scale);
  expect(png.height).toBe(height * scale);
  expect(png.edge).toEqual([240, 80, 40, 255]);
  expect(png.surface).toEqual([32, 160, 96, 255]);
  expect(await desktop.evaluate('window.extensionDraft.sends.length')).toBe(0);

  const reopened = await loaded.openPopup();

  await expect(reopened.locator('[aria-label="Connected conversation"]')).toBeAttached();

  return reopened;
};

// With EXTENSION_FIXTURE_EVIDENCE=1, the desktop window, popup and captures are saved to look at.
const saveEvidence = async (desktop: Page, popup: Page, deviceScaleFactor: number) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-extension-evidence-'));

  try {
    await desktop.screenshot({ path: join(directory, 'desktop.png') });
    await popup.screenshot({ path: join(directory, 'popup.png'), fullPage: true });

    for (const [index, name] of ['viewport', 'mouse', 'keyboard'].entries()) {
      const capture = ExtensionPickSchema.parse(await picks(desktop, `[${index + 1}].pick`));

      await Bun.write(join(directory, `${name}.png`), Buffer.from(capture.image, 'base64'));
    }

    console.info(`Extension fixture screenshots (DPR ${deviceScaleFactor}): ${directory}`);
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
};

loadedTest(
  'production manifest grants toolbar activeTab but rejects pairing without backend-host permission',
  async (desktop, { draft, popup }) => {
    const result = await popup.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

      if (tab?.id === undefined) throw new Error('No active source tab.');

      const [injected, screenshot] = await Promise.all([
        chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => ({ title: document.title, top: window === window.top }),
        }),
        chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' }),
      ]);

      return {
        injected: injected.map((item) => item.result),
        png: screenshot.startsWith('data:image/png;base64,iVBORw0KGgo'),
        permissions: await chrome.permissions.getAll(),
      };
    });

    expect(result).toMatchObject({
      injected: [{ title: 'Local capture source', top: true }],
      png: true,
      permissions: { origins: [] },
    });

    const reply = PopupResponseSchema.parse(
      await popup.evaluate(
        (code) => chrome.runtime.sendMessage({ action: 'pair', code }),
        await draft.issueCode(),
      ),
    );

    expect(reply).toMatchObject({ ok: false, error: expect.stringContaining('Allow access') });
    expect((await draft.service.pairings.list()).pairings).toEqual([]);
    expect(await chips(desktop)).toEqual(['Page · existing.example']);
  },
);

test.describe('with loopback granted', () => {
  test.use({ grantFixtureHost: true });

  for (const deviceScaleFactor of [1, 2])
    test.describe(`at DPR ${deviceScaleFactor}`, () => {
      test.use({ deviceScaleFactor });

      loadedTest(
        `MV3 imports viewport PNGs and cropped mouse and keyboard picks at DPR ${deviceScaleFactor} into a separate desktop browser`,
        async (desktop, loaded) => {
          await connect(loaded);

          const { draft, popup, sourceUrl } = loaded;

          expect(
            await popup.evaluate(() =>
              chrome.permissions.contains({ origins: ['http://127.0.0.1/*'] }),
            ),
          ).toBe(true);
          expect(
            await popup.evaluate(() =>
              chrome.permissions.contains({ origins: ['http://localhost/*'] }),
            ),
          ).toBe(false);
          expect((await draft.service.pairings.list()).pairings).toMatchObject([
            { extensionId: loaded.id, revokedAt: null },
          ]);
          await clickButton(popup, 'Capture page');
          await count(desktop, 2);
          expect(await chips(desktop)).toEqual([
            'Page · existing.example',
            `Page · ${new URL(sourceUrl).host}`,
          ]);
          await expect
            .poll(() =>
              desktop.evaluate(
                `document.querySelector('.composer .pick-chip:last-child img')?.naturalWidth > 1`,
              ),
            )
            .toBe(true);
          await captureAdded(popup);

          const viewport = await inspectCapture(desktop, loaded);
          const { width, height, density } = viewport.png.source;

          expect(density).toBe(deviceScaleFactor);
          expect(viewport.capture.kind).toBe('view');
          expect(viewport.capture.size).toEqual({ width, height });
          expect(viewport.capture.box).toBeUndefined();
          expect(viewport.png.width).toBe(width * density);
          expect(viewport.png.height).toBe(height * density);
          expect(viewport.png.edge).toEqual([17, 34, 51, 255]);
          expect(viewport.png.surface).toEqual([17, 34, 51, 255]);
          expect(viewport.png.pageButton).toEqual([32, 160, 96, 255]);

          const scale = viewport.png.width / width;
          const mousePopup = await pick(desktop, loaded, popup, false, 3, scale);
          const keyboardPopup = await pick(desktop, loaded, mousePopup, true, 4, scale);

          expect(await chips(desktop)).toEqual([
            'Page · existing.example',
            `Page · ${new URL(sourceUrl).host}`,
            'button',
            'button',
          ]);
          await expect(desktop.locator('.composer .cm-content')).toHaveText(
            'Keep my unsent draft.',
          );

          if (process.env.EXTENSION_FIXTURE_EVIDENCE === '1')
            await saveEvidence(desktop, keyboardPopup, deviceScaleFactor);

          const beforeFull = await picks(desktop, '.map(pick => pick.id)');

          await captureQuota();
          await clickButton(keyboardPopup, 'Capture page');
          await expect(keyboardPopup.getByRole('alert')).toContainText(
            EXTENSION_DELIVERY_ERRORS.full,
          );
          expect(await picks(desktop, '.map(pick => pick.id)')).toEqual(beforeFull);
          expect(await chips(desktop)).toEqual([
            'Page · existing.example',
            `Page · ${new URL(sourceUrl).host}`,
            'button',
            'button',
          ]);
          await desktop.locator('[aria-label="Remove Page · existing.example"]').click();
          await count(desktop, 3);
          await clickButton(keyboardPopup, 'Capture page');
          await count(desktop, 4);
          await captureAdded(keyboardPopup);

          const recapture = await inspectCapture(desktop, loaded);

          expect(recapture.capture.size).toEqual(viewport.capture.size);
          expect(recapture.capture.box).toBeUndefined();
          expect(recapture.png).toMatchObject({
            width: viewport.png.width,
            height: viewport.png.height,
            edge: [17, 34, 51, 255],
            pageButton: [32, 160, 96, 255],
          });
          await clickButton(keyboardPopup, 'Disconnect');
          await expect(keyboardPopup.locator('input[name="code"]')).toBeAttached();
          expect(
            await keyboardPopup.evaluate(async () =>
              Object.keys(await chrome.storage.local.get(null)),
            ),
          ).not.toContain('visor-backend-pairing');
          expect(await desktop.evaluate('window.extensionDraft.sends.length')).toBe(0);
        },
      );
    });

  loadedTest(
    'a code generated in Settings pairs and captures without changing the desktop receiver',
    async (desktop, loaded) => {
      const { draft, popup } = loaded;
      const settings = desktop.locator('.browser-extension-settings');

      await desktop.locator('[data-settings]').click();
      await expect(settings).toBeAttached();
      await expect(desktop.locator('.composer')).toHaveCount(0);
      await settings.getByRole('button', { name: 'Generate connection code', exact: true }).click();

      const field = settings.locator('input[readonly]');

      await expect(field).not.toHaveValue('');

      const code = await field.inputValue();

      // Nothing's paired yet, so the window isn't listening.
      expect(draft.service.inbox.receivers()).toEqual([]);
      await connect(loaded, code);
      await expect.poll(() => draft.service.inbox.receivers().length).toBe(1);

      const receivers = draft.service.inbox.receivers();

      await clickButton(popup, 'Capture page');
      await expect.poll(() => picks(desktop, '.length')).toBe(2);
      await captureAdded(popup);
      expect(draft.service.inbox.receivers()).toEqual(receivers);
      await desktop.locator('[data-workspace]').click();
      await count(desktop, 2);
      expect(await chips(desktop)).toEqual([
        'Page · existing.example',
        `Page · ${new URL(loaded.sourceUrl).host}`,
      ]);
      expect(draft.service.inbox.receivers()).toEqual(receivers);
      await clickButton(popup, 'Capture page');
      await count(desktop, 3);
    },
  );

  loadedTest(
    'a closed desktop receiver rejects capture without sending a message',
    async (desktop, loaded) => {
      await connect(loaded);
      await desktop.locator('[data-close-desktop]').click();
      await expect.poll(() => loaded.draft.service.inbox.receivers().length).toBe(0);
      await clickButton(loaded.popup, 'Capture page');
      await expect(loaded.popup.getByRole('alert').first()).toBeAttached();
      expect(await picks(desktop, '.map(item => item.pick.title)')).toEqual(['existing']);
    },
  );

  loadedTest(
    'navigating the source to a restricted page prevents capture',
    async (desktop, loaded) => {
      await connect(loaded);
      await loaded.popup.close();
      await loaded.source.goto('about:blank');

      const popup = await loaded.openPopup();

      await expect(popup.locator('.source-unavailable')).toContainText(
        'Chrome’s own pages can’t be captured',
      );

      const reply = PopupResponseSchema.parse(
        await popup.evaluate(async () => {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

          if (tab?.id === undefined) throw new Error('No restricted source tab.');

          return chrome.runtime.sendMessage({ action: 'capture', tabId: tab.id });
        }),
      );

      expect(reply).toMatchObject({ ok: false });
      expect(await chips(desktop)).toEqual(['Page · existing.example']);
    },
  );

  loadedTest(
    'real backend routes control only an explicitly approved loaded Chrome tab',
    async (desktop, loaded) => {
      await connect(loaded);

      const control = loaded.draft.service.control;
      const key = 'chat-extension';

      expect(await control.list(key)).toEqual({ grants: [] });
      await expect(control.execute(key, { type: 'snapshot' })).rejects.toThrow(
        'Enable Allow agent control',
      );
      // The switch's input is hidden under the control, which takes the click.
      await loaded.popup.locator('.switch').click();
      await expect.poll(async () => (await control.list(key)).grants.length).toBe(1);
      expect(await control.list('chat-next')).toEqual({ grants: [] });
      await loaded.popup.close();
      await loaded.source.bringToFront();
      await loaded.source.evaluate(() => {
        document.querySelector('#pick-me')?.addEventListener('click', (event) => {
          const button = event.currentTarget;

          if (button instanceof HTMLElement)
            button.dataset.clicks = String(Number(button.dataset.clicks ?? 0) + 1);
        });
      });

      const snapshot = await control.execute(key, { type: 'snapshot' });

      if (snapshot.type !== 'text') throw new Error('The real worker did not return a snapshot.');

      const content = JSON.parse(snapshot.text) as { content: string[] };

      const node = content.content
        .map((line) => line.match(/^\[([a-f0-9-]{36})\] button /)?.[1])
        .find(Boolean);

      if (!node) throw new Error('The fixture button was not in the snapshot.');

      const target = loaded.source.locator('#pick-me');

      expect(await control.execute(key, { type: 'click', node })).toMatchObject({ type: 'text' });
      await expect(target).toHaveAttribute('data-clicks', '1');
      expect(await control.execute(key, { type: 'click', node })).toEqual({
        type: 'error',
        code: 'stale',
      });
      await expect(target).toHaveAttribute('data-clicks', '1');
      expect(await control.execute(key, { type: 'screenshot' })).toMatchObject({
        type: 'image',
        mimeType: 'image/png',
      });

      const popup = await loaded.openPopup();

      await expect(popup.getByRole('switch')).toBeChecked();
      await popup.locator('.switch').click();
      await expect.poll(async () => (await control.list(key)).grants.length).toBe(0);
      await expect(control.execute(key, { type: 'snapshot' })).rejects.toThrow(
        'Enable Allow agent control',
      );
      expect(await chips(desktop)).toEqual(['Page · existing.example']);
    },
  );

  loadedTest(
    'revoking the backend capability prevents another capture from reaching the desktop',
    async (desktop, loaded) => {
      await connect(loaded);

      const pairing = (await loaded.draft.service.pairings.list()).pairings[0];

      if (!pairing) throw new Error('No fixture pairing.');

      expect(
        (await loaded.draft.ownerRequest(`/pairings/${pairing.id}`, undefined, 'DELETE')).ok,
      ).toBe(true);
      await clickButton(loaded.popup, 'Capture page');
      await expect(loaded.popup.getByRole('alert').first()).toBeAttached();
      expect(await chips(desktop)).toEqual(['Page · existing.example']);
      expect(
        await loaded.popup.evaluate(async () => Object.keys(await chrome.storage.local.get(null))),
      ).not.toContain('visor-backend-pairing');
    },
  );
});
