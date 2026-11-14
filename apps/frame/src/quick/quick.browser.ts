import type { Page } from '@playwright/test';
import { FrameBrightnessSchema } from '@visor/shared/frame';

import { expect, FRAME_SCREEN, photoShown, test } from '../testing/frame.fixture';
import type { FrameServer } from '../testing/server.fixture';

test.use(FRAME_SCREEN);

/** The dashboard, woken from the photos, with the quick controls open. */
const openQuick = async (page: Page, openFrame: () => Promise<void>) => {
  await openFrame();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();
  await page.getByRole('button', { name: 'Quick controls', exact: true }).tap();

  const sheet = page.getByRole('dialog', { name: 'Quick controls' });

  await expect(sheet).toBeVisible();

  return sheet;
};

const posted = (frame: FrameServer, path: string) =>
  frame.calls.filter((call) => call.path === path).map(({ body }) => body);

/** The black over the page, as opaque as the level asks, or 0 without one. */
const dim = (page: Page) =>
  page.evaluate(() => {
    const cover = document.querySelector('.screen-dim');

    return cover ? Number(getComputedStyle(cover).opacity) : 0;
  });

/** Drags a slider from where it is to `share` of the way along it. */
const drag = async (page: Page, name: string, share: number, hold?: () => Promise<void>) => {
  const box = await page.getByRole('slider', { name, exact: true }).boundingBox();

  if (!box) throw new Error(`No ${name} slider`);

  const y = box.y + box.height / 2;

  await page.mouse.move(box.x + box.width * 0.5, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * share, y, { steps: 5 });
  await hold?.();
  await page.mouse.up();
};

test('opens from the header over the tab, beside the photos button, and closes', async ({
  page,
  openFrame,
}) => {
  const sheet = await openQuick(page, openFrame);
  const quick = page.getByRole('button', { name: 'Quick controls', exact: true });
  const photos = page.getByRole('button', { name: 'Back to photos' });

  const [quickBox, photosBox, sheetBox] = await Promise.all([
    quick.boundingBox(),
    photos.boundingBox(),
    sheet.boundingBox(),
  ]);

  // The same size as the photos button, just left of it, and the sheet under the header.
  expect(quickBox?.width).toBe(photosBox?.width);
  expect(quickBox?.height).toBe(photosBox?.height);
  expect((quickBox?.x ?? 0) + (quickBox?.width ?? 0)).toBeLessThan(photosBox?.x ?? 0);
  expect(sheetBox?.y).toBeGreaterThanOrEqual(80);
  expect((sheetBox?.y ?? 0) + (sheetBox?.height ?? 0)).toBeLessThanOrEqual(800);
  await expect(quick).toHaveAttribute('aria-expanded', 'true');
  await expect(sheet.getByRole('heading', { name: 'Screen' })).toBeVisible();
  await expect(sheet.getByRole('heading', { name: 'Photos' })).toBeVisible();

  await sheet.getByRole('button', { name: 'Close quick controls' }).tap();
  await expect(sheet).toBeHidden();
  await expect(quick).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
});

test('the gear toggles the sheet, and a header tab closes it and switches', async ({
  page,
  openFrame,
}) => {
  const sheet = await openQuick(page, openFrame);
  const quick = page.getByRole('button', { name: 'Quick controls', exact: true });

  await quick.tap();
  await expect(sheet).toBeHidden();
  await expect(quick).toHaveAttribute('aria-expanded', 'false');

  await quick.tap();
  await expect(sheet).toBeVisible();
  await page.getByRole('button', { name: 'Home' }).tap();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
});

test('applies the brightness over the page while dragged, and posts it when let go', async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('brightness', { day: 80, night: 5 });

  const sheet = await openQuick(page, openFrame);

  await expect(sheet.getByText('80%')).toBeVisible();
  expect(await dim(page)).toBeCloseTo(0.16);

  // Dragged near the start: about 5%, shown before anything is posted.
  await drag(page, 'Brightness', 0.02, async () => {
    expect(await dim(page)).toBeGreaterThan(0.7);
    expect(posted(frame, '/brightness')).toEqual([]);
  });

  await expect.poll(() => posted(frame, '/brightness')).toHaveLength(1);

  const sent = FrameBrightnessSchema.parse(posted(frame, '/brightness')[0]);
  const day = sent.day ?? 0;

  expect(sent.night).toBe(5);
  expect(day).toBeGreaterThanOrEqual(5);
  expect(day).toBeLessThanOrEqual(10);
  await expect(sheet.getByText(`${day}%`)).toBeVisible();
  expect(await dim(page)).toBeCloseTo((1 - day / 100) * 0.8);

  // The night's level is posted whole, the day's with it.
  await drag(page, 'Brightness at night', 1);
  await expect.poll(() => posted(frame, '/brightness').at(-1)).toEqual({ day, night: 40 });
  await expect(sheet.getByText('40%')).toBeVisible();
});

test("uses the frame's own brightness, with nothing over the page and the slider off", async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('brightness', { day: 50, night: 8 });

  const sheet = await openQuick(page, openFrame);

  const own = sheet.getByRole('switch', {
    name: 'Use the frame’s own brightness',
  });

  await expect(own).toHaveAttribute('aria-checked', 'false');
  expect(await dim(page)).toBeCloseTo(0.4);

  await own.tap();
  await expect(own).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => posted(frame, '/brightness')).toEqual([{ night: 8 }]);
  await expect(sheet.getByText('Frame’s own', { exact: true })).toBeVisible();
  await expect(sheet.getByRole('slider', { name: 'Brightness', exact: true })).toBeDisabled();
  expect(await dim(page)).toBe(0);

  // Back on, at full, from Visor's echo as from any frame's.
  await own.tap();
  await expect.poll(() => posted(frame, '/brightness').at(-1)).toEqual({ day: 100, night: 8 });
  await expect(sheet.getByRole('slider', { name: 'Brightness', exact: true })).toBeEnabled();
});

test("goes back to the brightness before when Visor doesn't take it", async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('brightness', { day: 50, night: 8 });

  const sheet = await openQuick(page, openFrame);

  frame.failNext('/brightness');
  await sheet.getByRole('switch', { name: 'Use the frame’s own brightness' }).tap();
  await expect(page.getByRole('alert')).toHaveText(
    "Couldn't change the brightness. It stays as it was.",
  );
  await expect(sheet.getByText('50%')).toBeVisible();
  expect(await dim(page)).toBeCloseTo(0.4);
});

test("dims a modal dialog's card as much as the page under it", async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('brightness', { day: 50, night: 8 });
  await openFrame();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();
  await page
    .locator('.card.events')
    .getByRole('button', { name: /Dentist/ })
    .tap();

  const card = page.getByRole('dialog', { name: 'Dentist' }).locator('.modal-card');

  await expect(card).toBeVisible();
  expect(await dim(page)).toBeCloseTo(0.4);
  expect(
    Number(await card.evaluate((element) => getComputedStyle(element, '::after').opacity)),
  ).toBeCloseTo(0.4);
});

test('stays awake for an hour, holding off the photos, until tapped again', async ({
  page,
  openFrame,
}) => {
  await page.clock.install();

  const sheet = await openQuick(page, openFrame);
  const awake = sheet.getByRole('button', { name: /Stay awake/ });

  await awake.tap();
  await expect(sheet.getByRole('button', { name: /Awake until/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await sheet.getByRole('button', { name: 'Close quick controls' }).tap();

  // Past the minute the dashboard waits untouched, it stays.
  await page.clock.runFor(5 * 60_000);
  await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();

  // Ended early, the minute's wait starts again.
  await page.getByRole('button', { name: 'Quick controls', exact: true }).tap();
  await sheet.getByRole('button', { name: /Awake until/ }).tap();
  await expect(sheet.getByRole('button', { name: /Stay awake/ })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await page.clock.runFor(61_000);
  await expect(page.getByRole('button', { name: 'Show today' })).toBeVisible();
});

test('shows the night clock now at the night brightness, until a touch wakes the dashboard', async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('brightness', { day: 90, night: 10 });

  const sheet = await openQuick(page, openFrame);

  await sheet.getByRole('button', { name: /Night clock now/ }).tap();
  await expect(page.locator('.idle.is-night')).toBeVisible();
  expect(await dim(page)).toBeCloseTo(0.72);

  await page.getByRole('button', { name: 'Show today' }).tap();
  await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
  expect(await dim(page)).toBeCloseTo(0.08);

  // Back at rest it's the photos again, by day.
  await page.getByRole('button', { name: 'Back to photos' }).tap();
  await photoShown(page);
  await expect(page.locator('.idle.is-night')).toHaveCount(0);
});

test('keeps Stay awake and the night clock asked for through a reload', async ({
  page,
  openFrame,
}) => {
  const sheet = await openQuick(page, openFrame);

  await sheet.getByRole('button', { name: /Stay awake/ }).tap();
  await expect(sheet.getByRole('button', { name: /Awake until/ })).toBeVisible();

  const until = await sheet.getByRole('button', { name: /Awake until/ }).textContent();

  // Back on the tabs it keeps up, with the same end.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
  await page.getByRole('button', { name: 'Quick controls', exact: true }).tap();
  await expect(sheet.getByRole('button', { name: /Awake until/ })).toHaveText(until ?? '');

  // The night clock holds through a reload until a touch.
  await sheet.getByRole('button', { name: /Night clock now/ }).tap();
  await expect(page.locator('.idle.is-night')).toBeVisible();
  await page.reload();
  await expect(page.locator('.idle.is-night')).toBeVisible();
  await page.getByRole('button', { name: 'Show today' }).tap();
  await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
  await expect(page.locator('.idle.is-night')).toHaveCount(0);
});

test('chooses where the photos come from and their order, in a list that scrolls', async ({
  page,
  frame,
  openFrame,
}) => {
  const sheet = await openQuick(page, openFrame);
  const sources = sheet.getByRole('radiogroup', { name: 'Show photos from' });
  const recent = sources.getByRole('radio', { name: /Recent photos/ });

  await expect(recent).toContainText('Your last 120');
  await expect(sources.getByRole('radio', { name: /Family/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(sources.getByRole('radio', { name: /Trips/ })).toContainText('1,208 photos');
  await expect(sources.getByRole('radio', { name: /Test chambers/ })).toContainText('1 photo');

  // More albums than fit: the list scrolls, and the sheet stays inside the frame.
  expect(await sources.evaluate((list) => list.scrollHeight > list.clientHeight)).toBe(true);
  await sources.getByRole('radio', { name: /Test chambers/ }).scrollIntoViewIfNeeded();
  await expect(sources.getByRole('radio', { name: /Test chambers/ })).toBeInViewport();

  await recent.scrollIntoViewIfNeeded();
  await recent.tap();
  await expect(recent).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => posted(frame, '/photo-source')).toEqual([{ source: { kind: 'recent' } }]);

  const order = sheet.getByRole('radiogroup', { name: 'Order' });

  await order.getByRole('radio', { name: 'Shuffled' }).tap();
  await expect(order.getByRole('radio', { name: 'Shuffled' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect.poll(() => posted(frame, '/photo-source').at(-1)).toEqual({ order: 'shuffle' });

  // A choice Visor refused goes back.
  frame.failNext('/photo-source');
  await order.getByRole('radio', { name: 'Random' }).tap();
  await expect(page.getByRole('alert')).toHaveText(
    "Couldn't change the photos. They stay as they were.",
  );
  await expect(order.getByRole('radio', { name: 'Shuffled' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('reads the photo choices again after a refused one, a pick made meanwhile kept', async ({
  page,
  frame,
  openFrame,
}) => {
  const sheet = await openQuick(page, openFrame);
  const sources = sheet.getByRole('radiogroup', { name: 'Show photos from' });
  const order = sheet.getByRole('radiogroup', { name: 'Order' });
  const family = sources.getByRole('radio', { name: /Family/ });

  await expect(family).toHaveAttribute('aria-checked', 'true');

  // The source is refused while the order, picked before its answer, goes through.
  const release = frame.hold();

  frame.failNext('/photo-source');
  await sources.getByRole('radio', { name: /Recent photos/ }).tap();
  await order.getByRole('radio', { name: 'Shuffled' }).tap();
  await expect.poll(() => posted(frame, '/photo-source')).toHaveLength(2);
  release();

  await expect(page.getByRole('alert')).toHaveText(
    "Couldn't change the photos. They stay as they were.",
  );
  await expect(family).toHaveAttribute('aria-checked', 'true');
  await expect(sources.getByRole('radio', { name: /Recent photos/ })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await expect(order.getByRole('radio', { name: 'Shuffled' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('says to connect Immich instead of listing albums without it', async ({
  page,
  frame,
  openFrame,
}) => {
  frame.setPhotoChoices({ connected: false, order: 'album', albums: [] });

  const sheet = await openQuick(page, openFrame);

  await expect(sheet.getByText('Connect Immich in Visor’s Connectors')).toBeVisible();
  await expect(sheet.getByRole('radiogroup')).toHaveCount(0);
  await expect(sheet.getByRole('switch', { name: 'Pause slideshow' })).toBeVisible();
});

test('pauses the slideshow on its photo, remembered across a reload', async ({
  page,
  openFrame,
}) => {
  await page.clock.install();

  const sheet = await openQuick(page, openFrame);
  const pause = sheet.getByRole('switch', { name: 'Pause slideshow' });

  await pause.tap();
  await expect(pause).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'Back to photos' }).tap();
  await photoShown(page);

  const front = () => page.locator('.slide.is-front .photo').first().getAttribute('src');

  const first = await front();

  // Far past the album's 8 seconds a photo, it's still the same one.
  await page.clock.runFor(30_000);
  expect(await front()).toBe(first);

  await page.reload();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();
  await page.getByRole('button', { name: 'Quick controls', exact: true }).tap();
  await expect(sheet.getByRole('switch', { name: 'Pause slideshow' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('says where this frame is connected and when it last heard, and reloads', async ({
  page,
  frame,
  openFrame,
}) => {
  const sheet = await openQuick(page, openFrame);
  const info = sheet.getByRole('group', { name: 'This frame' });

  await expect(info).toContainText(`Connected to Visor on ${new URL(frame.origin).host}`);
  await expect(info).toContainText('Updated just now');

  frame.refuseStreams(true);
  frame.dropStreams();
  await expect(info).toContainText('Not connected to Visor');

  frame.refuseStreams(false);

  const reloaded = page.waitForEvent('load');

  await info.getByRole('button', { name: 'Reload' }).tap();
  await reloaded;
  await photoShown(page);
});
