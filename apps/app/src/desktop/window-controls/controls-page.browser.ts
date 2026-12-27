import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser/browser.fixture';

import { WINDOW_CONTROLS } from '../interactions';
import { windowControlsDelivery, windowControlsPreload } from './controls-page';

const ADDRESS = 'http://window.test/';
const TOKEN = 'token';
const ROW = WINDOW_CONTROLS.height / 2;
const BUTTON = WINDOW_CONTROLS.width / 3;

const PAGE = `<!doctype html><html style="--text:rgb(1, 2, 3)"><body style="margin:0">
<header class="topbar" style="display:flex;box-sizing:border-box;height:${WINDOW_CONTROLS.height}px">
<h1 style="flex:1">Chat</h1><button>Sign out</button></header>
<input aria-label="Message"></body></html>`;

const openPage = async (page: Page, { drags = false } = {}) => {
  const sent: unknown[] = [];

  await page.exposeFunction('__electrobunSendToHost', (message: unknown) => {
    sent.push(message);
  });
  await page.addInitScript(windowControlsPreload({ token: TOKEN, drags }));
  await page.route(ADDRESS, (route) => route.fulfill({ contentType: 'text/html', body: PAGE }));
  await page.goto(ADDRESS);

  const expectSent = (...controls: string[]) =>
    expect
      .poll(() => sent.splice(0))
      .toEqual(controls.map((control) => ({ token: TOKEN, control })));

  await expectSent('ready');

  const expectDrags = (...edges: string[]) =>
    expect.poll(() => sent.splice(0)).toEqual(edges.map((drag) => ({ token: TOKEN, drag })));

  return { expectSent, expectDrags };
};

// oxlint-disable-next-line visor/comments -- Playwright can't look into a closed shadow root
const pressControl = async (page: Page, fromRight: number) => {
  const width = page.viewportSize()?.width ?? 0;

  await page.mouse.click(width - BUTTON * (fromRight - 0.5), ROW);
};

test('the buttons sit in the corner and leave the keyboard where it was', async ({ page }) => {
  const { expectSent } = await openPage(page);
  const message = page.getByLabel('Message');

  await message.fill('half a ');
  await pressControl(page, 3);
  await expectSent('minimize');
  await pressControl(page, 2);
  await expectSent('maximize');
  await pressControl(page, 1);
  await expectSent('close');

  await page.keyboard.type('message');
  await expect(message).toHaveValue('half a message');
});

test('F11 fills the screen, and a double-click on the top row maximizes the window', async ({
  page,
}) => {
  const { expectSent } = await openPage(page);

  await page.keyboard.press('F11');
  await expectSent('fullscreen');
  await page.getByRole('heading', { name: 'Chat' }).dblclick();
  await expectSent('maximize');

  await page.getByRole('button', { name: 'Sign out' }).dblclick();
  await page.keyboard.press('F11');
  await expectSent('fullscreen');
});

test('a page that knows nothing of the buttons still leaves them room', async ({ page }) => {
  await openPage(page);

  const right = await page
    .getByRole('button', { name: 'Sign out' })
    .evaluate((button) => innerWidth - button.getBoundingClientRect().right);

  expect(right).toBeGreaterThan(WINDOW_CONTROLS.width);
});

test("the buttons take the page's color and outlast what the page does to itself", async ({
  page,
}) => {
  const { expectSent } = await openPage(page);
  const controls = page.locator('visor-window-controls');

  await expect(controls).toHaveCSS('color', 'rgb(1, 2, 3)');
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--text', 'rgb(4, 5, 6)');
    document.documentElement.replaceChildren(document.createElement('body'));
  });
  await expect(controls).toHaveCSS('color', 'rgb(4, 5, 6)');
  await pressControl(page, 1);
  await expectSent('close');
});

const dragFrom = async (page: Page, x: number, y: number) => {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y + 30, { steps: 3 });
  await page.mouse.up();
};

test('where the page reports drags, the top row moves the window and its edges resize it', async ({
  page,
}) => {
  const { expectSent, expectDrags } = await openPage(page, { drags: true });
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };

  await dragFrom(page, 40, ROW);
  await expectDrags('move');
  await dragFrom(page, 1, height / 2);
  await dragFrom(page, width / 2, 1);
  await dragFrom(page, width - 2, height - 2);
  await expectDrags('w', 'n', 'se');

  await page.getByRole('heading', { name: 'Chat' }).click();
  await dragFrom(page, 40, height / 2);
  await page.evaluate(windowControlsDelivery({ maximized: true, fills: true, active: true }));
  await dragFrom(page, 1, height / 2);
  await pressControl(page, 1);
  await expectSent('close');
});
