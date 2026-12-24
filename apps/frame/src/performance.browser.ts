import type { Page } from '@playwright/test';

import {
  expect,
  FRAME_SCREEN,
  heapAfterGc,
  photoShown,
  resourcesAfterGc,
  test,
} from './testing/frame.fixture';
import { fixtureHome, fixturePhotos } from './testing/sections.fixture';

test.use(FRAME_SCREEN);

const note = (name: string, value: number, unit: string) => {
  test.info().annotations.push({ type: name, description: `${value.toFixed(1)} ${unit}` });
  console.log(`${name}: ${value.toFixed(1)} ${unit}`);
};

const instrument = (page: Page) =>
  page.addInitScript(() => {
    const counts = { intervals: 0, frames: 0, timeouts: [] as { delay: number }[] };
    const record = Object.assign(window, { __frame: { counts } });
    const realInterval = window.setInterval.bind(window);
    const realFrame = window.requestAnimationFrame.bind(window);
    const realTimeout = window.setTimeout.bind(window);

    record.setInterval = ((...args: Parameters<typeof setInterval>) => {
      counts.intervals++;

      return realInterval(...args);
    }) as typeof setInterval;
    record.setTimeout = ((handler: TimerHandler, delay?: number, ...rest: unknown[]) => {
      counts.timeouts.push({ delay: delay ?? 0 });

      return realTimeout(handler, delay, ...rest);
    }) as typeof setTimeout;
    record.requestAnimationFrame = (callback) => {
      counts.frames++;

      return realFrame(callback);
    };
  });

type Recorded = {
  counts: { intervals: number; frames: number; timeouts: { delay: number }[] };
};

const recorded = (page: Page) =>
  page.evaluate(() => (window as unknown as { __frame: Recorded }).__frame);

const loadedPhotos = (page: Page) =>
  page.evaluate(() => [...document.images].filter((image) => image.getAttribute('src')).length);

const dashboardLoaded = (page: Page) => expect(page.locator('.active')).toBeAttached();

test('runs nothing while idle but the photo timer and the clock', async ({
  page,
  frame,
  openFrame,
}) => {
  // oxlint-disable-next-line visor/comments -- photo fades and clock ticks would skew the measurement
  // An hour a photo, so no swap's fade lands in the window watched below, and the start of a
  // minute, so no clock tick does either.
  frame.push('photos', fixturePhotos(3600));
  await page.clock.install({ time: new Date('2026-11-11T12:00:01Z') });
  await instrument(page);
  await openFrame();
  await photoShown(page);
  await dashboardLoaded(page);
  await expect
    .poll(() => page.evaluate(() => document.getAnimations().length), { timeout: 5000 })
    .toBe(0);

  const before = (await recorded(page)).counts;

  await page.clock.runFor(3000);

  const after = (await recorded(page)).counts;
  const timeouts = after.timeouts.slice(before.timeouts.length);

  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  expect(after.intervals).toBe(0);
  expect(after.frames - before.frames).toBe(0);
  expect(timeouts.filter(({ delay }) => delay < 5000)).toEqual([]);
  expect(await loadedPhotos(page)).toBe(1);
});

const frontPhoto = (page: Page) =>
  page.evaluate(() => document.querySelector('.slide.is-front .photo')?.getAttribute('src') ?? '');

const swap = async (page: Page) => {
  const before = await frontPhoto(page);

  await page.clock.runFor(8000);
  await expect.poll(() => frontPhoto(page)).not.toBe(before);
  await page.clock.runFor(1300);
};

test('swaps photos without touching anything outside the photo layer', async ({
  page,
  openFrame,
}) => {
  // At the start of a minute, so no clock tick lands among the swaps.
  await page.clock.install({ time: new Date('2026-11-11T12:00:01Z') });
  await openFrame();
  await photoShown(page);
  await page.clock.runFor(2500);
  await dashboardLoaded(page);

  await page.evaluate(() => {
    const outside: string[] = [];

    new MutationObserver((records) => {
      for (const record of records) {
        if (!(record.target instanceof Element && record.target.closest('.photos'))) {
          const { target, type, attributeName } = record;
          const element = target instanceof Element ? target : target.parentElement;

          outside.push(`${type} ${attributeName ?? ''} ${element?.nodeName}.${element?.className}`);
        }
      }
    }).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });

    Object.assign(window, { __outside: outside });
  });

  for (let index = 0; index < 3; index++) await swap(page);

  expect(
    await page.evaluate(() => (window as unknown as { __outside: string[] }).__outside),
  ).toEqual([]);
});

test('keeps the JS heap flat over 500 photo swaps and 500 stream updates', async ({
  page,
  frame,
  openFrame,
}) => {
  // From midday: the swaps run about 80 minutes of the frame's time, which from the real hour could
  // reach the night, when the frame reloads its page.
  await page.clock.install({ time: Date.parse('2026-11-11T12:00:00Z') });
  await openFrame();
  await photoShown(page);

  for (let index = 0; index < 20; index++) await swap(page);

  const start = await heapAfterGc(page);

  for (let index = 0; index < 500; index++) await swap(page);

  const swapped = await heapAfterGc(page);

  // The clock still runs on its own, so a swap may be fading: at most the two photos it crosses.
  expect(await loadedPhotos(page)).toBeLessThanOrEqual(2);

  await page.getByRole('button', { name: 'Show today' }).tap();
  await page.getByRole('button', { name: 'Home' }).tap();

  const home = fixtureHome();

  const update = (index: number) =>
    frame.push('home', {
      ...home,
      entities: home.entities.map((entity) =>
        entity.id === 'light.porch'
          ? { ...entity, state: index % 2 ? 'on' : 'off', brightness: index % 100 }
          : entity,
      ),
    });

  // Home's first render mounts its tiles, which isn't growth; the count starts after it. A light
  // with a brightness draws its slider, so the porch's level shows beside its name.
  const porch = page.locator('.light-slider').filter({ hasText: 'Porch light' });

  for (let index = 0; index < 20; index++) update(index);

  await expect(porch.locator('.card-status')).toHaveText('19%');

  const shown = await heapAfterGc(page);

  for (let index = 0; index < 500; index++) update(index);

  await expect(porch.locator('.card-status')).toHaveText('99%');

  const updated = await heapAfterGc(page);
  const mb = (bytes: number) => bytes / 1024 / 1024;

  note('heap-start', mb(start), 'MB');
  note('heap-after-500-swaps', mb(swapped), 'MB');
  note('heap-home-shown', mb(shown), 'MB');
  note('heap-after-500-updates', mb(updated), 'MB');
  expect(mb(swapped - start)).toBeLessThan(1);
  expect(mb(updated - shown)).toBeLessThan(1);
  expect(mb(updated)).toBeLessThan(40);
});

test('keeps browser resources flat across write requests and modal cycles', async ({
  page,
  frame,
  openFrame,
}) => {
  await openFrame();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();

  const toggle = page.locator('.card.todos input[type="checkbox"]').first();
  const chat = page.getByRole('button', { name: /Porch lights at sunset/i }).first();

  await expect(toggle).toBeVisible();
  await expect(chat).toBeVisible();

  await toggle.tap();
  await expect.poll(() => frame.calls.length).toBe(1);
  await toggle.tap();
  await expect.poll(() => frame.calls.length).toBe(2);

  await chat.tap();
  await page.getByRole('button', { name: 'Back to Today' }).tap();

  const before = await resourcesAfterGc(page);
  const startCalls = frame.calls.length;

  for (let index = 0; index < 12; index += 1) {
    await toggle.tap();
    await expect.poll(() => frame.calls.length).toBe(startCalls + index + 1);
  }

  for (let index = 0; index < 6; index += 1) {
    await chat.tap();
    await page.getByRole('button', { name: 'Back to Today' }).tap();
  }

  const after = await resourcesAfterGc(page);

  note('resources-growth-writes-and-modals', after - before, 'count');
  expect(after - before).toBeLessThanOrEqual(2);
});
