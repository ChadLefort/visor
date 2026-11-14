import type { Page } from '@playwright/test';
import { DEFAULT_FRAME_LAYOUT } from '@visor/shared/frame';
import { moveTouches } from '@visor/testing/browser-touch.fixture';

import { expect, FRAME_SCREEN, pauseClock, photoShown, test } from '../testing/frame.fixture';
import { fixturePhotos, fixtureVoice } from '../testing/sections.fixture';

test.use(FRAME_SCREEN);

/** The photos on the front slide, by id, and how each fills the screen. */
const front = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.slide.is-front .photo')]
      .filter((photo) => photo.getAttribute('src'))
      .map((photo) => ({
        id: decodeURIComponent(photo.getAttribute('src')?.split('/').at(-1) ?? ''),
        fit: photo.classList.contains('is-cover') ? 'cover' : 'contain',
      })),
  );

test('shows two portrait photos in a row side by side, as one slide', async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('photos', fixturePhotos(3600, 'album', ['portrait-a', 'portrait-b', 'one']));
  await openFrame();
  await photoShown(page);

  await expect
    .poll(() => front(page))
    .toEqual([
      { id: 'portrait-a', fit: 'cover' },
      { id: 'portrait-b', fit: 'cover' },
    ]);
  await expect(page.locator('.slide.is-front')).toHaveClass(/is-pair/);

  // Each fills its half, with the gap between them.
  const [left, right] = await page
    .locator('.slide.is-front .photo')
    .evaluateAll((photos) => photos.map((photo) => photo.getBoundingClientRect().toJSON()));

  expect(left).toMatchObject({ x: 0, width: 632 });
  expect(right).toMatchObject({ x: 648, width: 632 });
});

test('shows a lone portrait whole on the ground, and covers with the owner fill', async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('photos', fixturePhotos(3600, 'album', ['portrait-a', 'one', 'two']));
  await openFrame();
  await photoShown(page);
  await expect.poll(() => front(page)).toEqual([{ id: 'portrait-a', fit: 'contain' }]);

  frame.push('layout', { ...DEFAULT_FRAME_LAYOUT, photoFit: 'fill' });
  await expect.poll(() => front(page)).toEqual([{ id: 'portrait-a', fit: 'cover' }]);
});

test('changes photo on a sideways swipe and opens the dashboard on a tap', async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('photos', fixturePhotos(3600));
  await openFrame();
  await photoShown(page);
  await expect.poll(() => front(page)).toEqual([{ id: 'one', fit: 'cover' }]);

  await moveTouches(page, [{ from: { x: 900, y: 400 }, to: { x: 300, y: 410 } }]);
  await expect.poll(() => front(page)).toEqual([{ id: 'two', fit: 'cover' }]);
  await expect(page.getByRole('heading', { name: 'Needs you' })).toBeHidden();

  await moveTouches(page, [{ from: { x: 300, y: 400 }, to: { x: 900, y: 390 } }]);
  await expect.poll(() => front(page)).toEqual([{ id: 'one', fit: 'cover' }]);

  await page.getByRole('button', { name: 'Show today' }).tap();
  await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
});

test('keeps a photo up as the minute turns, and changes it when its time is up', async ({
  page,
  frame,
  openFrame,
}) => {
  // Noon where the tests run, so the night clock stays away; the minute turns 55 s in.
  await page.clock.install({ time: new Date('2026-11-11T12:00:05') });
  frame.push('photos', fixturePhotos(90));
  await openFrame();
  await photoShown(page);
  await expect.poll(() => front(page)).toEqual([{ id: 'one', fit: 'cover' }]);
  await pauseClock(page);

  // In steps, so the page renders the new minute before the photo's time is up.
  for (let step = 0; step < 9; step++) await page.clock.runFor(10_000);

  await expect.poll(() => front(page)).toEqual([{ id: 'two', fit: 'cover' }]);
});

/** Where each photo on the front slide sits in its box, as `object-position`. */
const positions = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.slide.is-front .photo')]
      .filter((photo) => photo.getAttribute('src'))
      .map((photo) => getComputedStyle(photo).objectPosition),
  );

test('crops a filling photo around its faces, and a little above its middle without them', async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('layout', { ...DEFAULT_FRAME_LAYOUT, photoFit: 'fill' });
  // A 600 by 800 portrait fills 1280 by 800 at 1280 by 1707, so 907 px of it go.
  frame.push('photos', {
    ...fixturePhotos(3600, 'album', ['portrait-a', 'one', 'two']),
    photos: [{ id: 'portrait-a', focus: [0.5, 0.6] }, { id: 'one' }, { id: 'two' }],
  });
  await openFrame();
  await photoShown(page);

  // The faces, 1024 px down, come to the middle: 624 of the 907 px go from the top.
  await expect.poll(() => positions(page)).toEqual(['50% 68.8%']);

  // Without a focus, 0.4 down comes to the middle: 283 of the 907 px go from the top.
  frame.push('photos', fixturePhotos(3600, 'album', ['portrait-a', 'one', 'two']));
  await expect.poll(() => positions(page)).toEqual(['50% 31.2%']);

  // A pair crops each half by its own faces: the first to its middle, the second as low as it goes.
  frame.push('photos', {
    ...fixturePhotos(3600, 'album', ['portrait-a', 'portrait-b', 'one']),
    photos: [
      { id: 'portrait-a', focus: [0.5, 0.5] },
      { id: 'portrait-b', focus: [0.3, 0.9] },
      { id: 'one' },
    ],
  });
  await expect.poll(() => positions(page)).toEqual(['50% 50%', '50% 100%']);

  // Whole photos stay as they were, centered on the ground.
  frame.push('layout', DEFAULT_FRAME_LAYOUT);
  frame.push('photos', {
    ...fixturePhotos(3600, 'album', ['portrait-a', 'one', 'two']),
    photos: [{ id: 'portrait-a', focus: [0.5, 0.9] }, { id: 'one' }, { id: 'two' }],
  });
  await expect.poll(() => front(page)).toEqual([{ id: 'portrait-a', fit: 'contain' }]);
  expect(await positions(page)).toEqual(['50% 50%']);
});

test('never shows a photo that has not loaded, and skips one that fails', async ({
  page,
  frame,
  openFrame,
}) => {
  test.setTimeout(60_000);
  // Every frame painted, a visible photo must be a loaded one; a broken or empty image is noted.
  await page.addInitScript(() => {
    const seen: string[] = [];
    const fronts = new Set<string>();

    Object.assign(window, { unloaded: seen, fronts });

    const check = () => {
      for (const slide of document.querySelectorAll('.slide')) {
        if (Number(getComputedStyle(slide).opacity) === 0) continue;

        for (const image of slide.querySelectorAll('img')) {
          const style = getComputedStyle(image);

          if (style.display === 'none' || style.visibility !== 'visible') continue;

          if (!image.complete || image.naturalWidth === 0)
            seen.push(image.getAttribute('src') ?? '(none)');
        }
      }

      const front = document.querySelector('.slide.is-front .photo')?.getAttribute('src');

      if (front) fronts.add(front);

      requestAnimationFrame(check);
    };

    requestAnimationFrame(check);
  });
  frame.push('photos', fixturePhotos(5, 'album', ['one', 'missing-a', 'slow-b']));
  await openFrame();
  await photoShown(page);

  const fronts = (): Promise<string[]> => page.evaluate(() => [...Reflect.get(window, 'fronts')]);

  // One, then past the missing one to the slow one, then round to one again.
  await expect.poll(fronts, { timeout: 30_000 }).toContain('/api/frame/photos/slow-b');
  expect(await fronts()).not.toContain('/api/frame/photos/missing-a');
  expect(await page.evaluate(() => (window as unknown as { unloaded: string[] }).unloaded)).toEqual(
    [],
  );
});

/** Each card over the photos: its blur, and how opaque the panel under its words is. */
const panels = (page: Page) =>
  page.locator('.widgets > *').evaluateAll((cards) =>
    cards.map((card) => ({
      blur: getComputedStyle(card).backdropFilter,
      opacity: getComputedStyle(card, '::before').opacity,
    })),
  );

test("draws the cards' panels at the owner's opacity and blur, live", async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('photos', fixturePhotos(3600));
  await openFrame();
  await photoShown(page);

  // As they always looked: the theme's background at 74%, no blur.
  await expect
    .poll(() => panels(page))
    .toEqual([
      { blur: 'none', opacity: '0.74' },
      { blur: 'none', opacity: '0.74' },
    ]);

  // Square, as each card clips its own corners: a weather card's ground starts under its sky.
  expect(
    await page
      .locator('.widgets > *')
      .evaluateAll((cards) =>
        cards.map((card) => getComputedStyle(card, '::before').borderTopLeftRadius),
      ),
  ).toEqual(['0px', '0px']);

  frame.push('layout', { ...DEFAULT_FRAME_LAYOUT, panelOpacity: 40, panelBlur: 12 });
  await expect
    .poll(() => panels(page))
    .toEqual([
      { blur: 'blur(12px)', opacity: '0.4' },
      { blur: 'blur(12px)', opacity: '0.4' },
    ]);

  // A layout from before the settings reads as the defaults.
  const { panelOpacity: _opacity, panelBlur: _blur, ...older } = DEFAULT_FRAME_LAYOUT;

  frame.push('layout', older);
  await expect
    .poll(() => panels(page))
    .toEqual([
      { blur: 'none', opacity: '0.74' },
      { blur: 'none', opacity: '0.74' },
    ]);
});

/** The docked voice panel's blur, how opaque its ground is, and its own background. */
const dockedPanel = (page: Page) =>
  page.locator('.voice.is-docked').evaluate((panel) => ({
    blur: getComputedStyle(panel).backdropFilter,
    opacity: getComputedStyle(panel, '::before').opacity,
    ground: getComputedStyle(panel, '::before').backgroundColor,
  }));

test("docks the voice panel on the cards' panel look, and keeps the night's own", async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('photos', fixturePhotos(3600));
  await openFrame();
  await photoShown(page);
  frame.push('voice', fixtureVoice('listening', { heard: 'Turn on the porch light' }));

  const card = await page
    .locator('.widgets > *')
    .first()
    .evaluate((first) => getComputedStyle(first, '::before').backgroundColor);

  await expect
    .poll(() => dockedPanel(page))
    .toEqual({ blur: 'none', opacity: '0.74', ground: card });

  frame.push('layout', { ...DEFAULT_FRAME_LAYOUT, panelOpacity: 40, panelBlur: 12 });
  await expect
    .poll(() => dockedPanel(page))
    .toEqual({ blur: 'blur(12px)', opacity: '0.4', ground: card });

  // Over the night clock, its own dark panel and no blur.
  const hour = new Date().getUTCHours();
  const at = (shift: number) => `${String((hour + shift + 24) % 24).padStart(2, '0')}:00`;

  frame.push('night', { start: at(-1), end: at(1) });

  const night = page.locator('.voice.is-docked.is-night');

  await expect(night).toBeVisible();
  expect(await night.evaluate((panel) => getComputedStyle(panel).backdropFilter)).toBe('none');
  expect(await night.evaluate((panel) => getComputedStyle(panel, '::before').content)).toBe('none');
});
