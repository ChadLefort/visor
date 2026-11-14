import type { Locator, Page } from '@playwright/test';
import { backendCaughtUp, expect, fakeBackend, test } from '@visor/testing/browser.fixture';
import * as z from 'zod';

import { devicesBackend, phone, tools, UDID } from './devices-backend.fixture';

// What the pane says without a screen is in DevicePane.test.tsx; this is the streamed screen, which
// needs WebCodecs, and where the pane and its taps land.

type Setup = Parameters<typeof devicesBackend>[0] & {
  noWebCodecs?: boolean;
  /** The panel's stored state, as an earlier session left it. */
  stored?: object;
};

const LIST = { devices: [phone(true)], tools: tools('/Applications/Xcode.app') };

const open = async (
  page: Page,
  openFixture: (entry: URL) => Promise<void>,
  { noWebCodecs, stored, ...setup }: Setup,
) => {
  const backend = devicesBackend(setup);

  await fakeBackend(page, backend.handleRequest);
  // The screen's stream stays open, as serve-sim's does, so the worker's server answers it.
  await page.route(/\/api\/devices\/[^/]+\/video/, (route) => route.continue());

  if (noWebCodecs)
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, 'VideoDecoder');
      Reflect.deleteProperty(window, 'EncodedVideoChunk');
    });

  if (stored)
    await page.addInitScript(
      (state) =>
        localStorage.setItem('visor:devices:panels', JSON.stringify({ state, version: 1 })),
      stored,
    );

  await openFixture(new URL('./DevicePane.fixture.tsx', import.meta.url));

  return backend;
};

const shell = (page: Page) => page.locator('.device-shell');
const screen = (page: Page) => page.locator('canvas.device-screen');

// Clicks the screen at a fraction of its width and height, as a tap there.
const tap = async (page: Page, target: Locator, x: number, y: number) => {
  const box = await target.boundingBox();

  if (!box) throw new Error('The screen has no box.');

  await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
};

const events = (posted: { body: unknown }[]) =>
  posted.flatMap((entry) => (entry.body as { events: unknown[] }).events);

test('boots a simulator that is off, then shows its screen', async ({ page, openFixture }) => {
  const backend = await open(page, openFixture, {
    list: { devices: [phone(false)], tools: tools('/Applications/Xcode.app') },
  });

  await expect(page.locator('.device-stage')).toContainText('Visor iPhone 17 is off');
  await page.getByRole('button', { name: 'Boot', exact: true }).click();
  await expect(shell(page)).toHaveAttribute('data-status', 'streaming');
  expect(backend.posted.map((entry) => entry.path)).toEqual([`/api/devices/${UDID}/boot`]);
});

test('plays the stream and sends taps, keys and Home as typed input', async ({
  page,
  openFixture,
}) => {
  const backend = await open(page, openFixture, { list: LIST });

  await expect(shell(page)).toHaveAttribute('data-status', 'streaming');
  await expect(screen(page)).toHaveJSProperty('width', 64);
  await tap(page, screen(page), 0.5, 0.25);
  // Only the key going down, so the screen sends no key up.
  await page.keyboard.down('h');
  await page.locator('[aria-label="Home"]').click();
  await expect.poll(() => events(backend.posted).length).toBeGreaterThanOrEqual(4);
  expect(events(backend.posted)).toEqual([
    { type: 'touch', phase: 'begin', x: 0.5, y: 0.25 },
    { type: 'touch', phase: 'end', x: 0.5, y: 0.25 },
    { type: 'key', phase: 'down', code: 'KeyH', key: 'h' },
    { type: 'button', button: 'home' },
  ]);
});

test('waits for a decoded keyframe before it calls the screen live, not just the seed', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, { list: LIST, seedOnly: true });
  await expect(screen(page)).toHaveJSProperty('width', 4);
  await expect(shell(page)).toHaveAttribute('data-status', 'waiting');
});

test('shows the MJPEG stream where the WebView has no WebCodecs', async ({ page, openFixture }) => {
  await open(page, openFixture, { list: LIST, noWebCodecs: true });

  const image = page.locator('img.device-screen');

  await expect(image).toHaveJSProperty('naturalWidth', 4);
  await expect(image).toHaveAttribute('src', `/api/devices/${UDID}/video?format=mjpeg`);
});

test('says why the screen failed and waits for Try again rather than asking again', async ({
  page,
  openFixture,
}) => {
  await page.clock.install();

  const backend = await open(page, openFixture, {
    list: LIST,
    videoError: 'The simulator is off. Boot it to see its screen.',
  });

  await expect(shell(page)).toHaveAttribute('data-status', 'error');
  await expect(shell(page)).toContainText('The simulator is off. Boot it to see its screen.');
  // Past the stream's 1 s retry, which an error never starts.
  await page.clock.runFor(1500);
  await backendCaughtUp(page);
  expect(backend.videos).toHaveLength(1);

  await page.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => backend.videos.length).toBe(2);
});

const rounded = (target: Locator) =>
  target.evaluate((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();

    return [left, top, width, height].map(Math.round).join(' ');
  });

test('loads the screen in the box its picture takes, so nothing moves when it shows', async ({
  page,
  openFixture,
}) => {
  const { promise: videoHeld, resolve: release } = Promise.withResolvers<void>();

  try {
    await open(page, openFixture, {
      list: LIST,
      videoHeld,
      // The 4x8 seed's shape, as the screen last showed.
      stored: { shapes: { [UDID]: 0.5 } },
    });
    await expect(shell(page)).toContainText('Connecting to Visor iPhone 17');
    await expect(page.locator('.device-bone-icon').first()).toBeAttached();

    const loading = await rounded(shell(page));

    release();
    await expect(shell(page)).toHaveAttribute('data-status', 'streaming');
    expect(await rounded(shell(page))).toBe(loading);
    await expect(page.locator('.device-bones')).toHaveCount(0);
  } finally {
    release();
  }
});

const SidePanesSchema = z.object({ state: z.object({ widths: z.object({ device: z.number() }) }) });

const storedWidth = async (page: Page) =>
  SidePanesSchema.parse(
    JSON.parse(
      (await page.evaluate(() => localStorage.getItem('visor:runs:side-panes'))) ?? 'null',
    ),
  ).state.widths.device;

test('resizes by drag and arrow keys, keeps the width and still taps where the pointer is', async ({
  page,
  openFixture,
}) => {
  // Wide enough that the window's room for the conversation doesn't cap the drag.
  await page.setViewportSize({ width: 1200, height: 800 });

  const backend = await open(page, openFixture, { list: LIST });
  const pane = page.locator('.device-pane');

  const paneWidth = () =>
    pane.evaluate((element) => Math.round(element.getBoundingClientRect().width));

  const handle = page.locator('[role="separator"][aria-label="Resize device"]');

  await expect(shell(page)).toHaveAttribute('data-status', 'streaming');
  expect(await paneWidth()).toBe(400);

  const box = await handle.boundingBox();

  if (!box) throw new Error('The resize handle has no box.');

  await page.mouse.move(box.x + 4, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x - 116, box.y + 100);
  await page.mouse.up();
  await expect.poll(paneWidth).toBe(520);
  expect(await storedWidth(page)).toBe(520);

  await handle.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(paneWidth).toBe(496);
  expect(await storedWidth(page)).toBe(496);

  // The screen keeps the 4x8 frame's shape at the new size, and a tap reads off that box.
  expect(
    await screen(page).evaluate((element) => {
      const { width, height } = element.getBoundingClientRect();

      return Math.round((width / height) * 100) / 100;
    }),
  ).toBe(0.5);

  await tap(page, screen(page), 0.25, 0.75);
  await expect.poll(() => backend.posted.length).toBeGreaterThan(0);
  expect(events(backend.posted)[0]).toEqual({ type: 'touch', phase: 'begin', x: 0.25, y: 0.75 });
});
