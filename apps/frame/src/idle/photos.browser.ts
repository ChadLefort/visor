import type { Page } from '@playwright/test';
import { DEFAULT_FRAME_LAYOUT } from '@visor/shared/frame/frame';
import { moveTouches } from '@visor/testing/browser/browser-touch.fixture';

import { expect, FRAME_SCREEN, pauseClock, photoShown, test } from '../testing/frame.fixture';
import { fixturePhotos, fixtureVoice } from '../testing/sections.fixture';

test.use(FRAME_SCREEN);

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
  frame.push('photos', {
    ...fixturePhotos(3600, 'album', ['portrait-a', 'one', 'two']),
    photos: [{ id: 'portrait-a', focus: [0.5, 0.6] }, { id: 'one' }, { id: 'two' }],
  });
  await openFrame();
  await photoShown(page);

  await expect.poll(() => positions(page)).toEqual(['50% 68.8%']);

  frame.push('photos', fixturePhotos(3600, 'album', ['portrait-a', 'one', 'two']));
  await expect.poll(() => positions(page)).toEqual(['50% 31.2%']);

  frame.push('photos', {
    ...fixturePhotos(3600, 'album', ['portrait-a', 'portrait-b', 'one']),
    photos: [
      { id: 'portrait-a', focus: [0.5, 0.5] },
      { id: 'portrait-b', focus: [0.3, 0.9] },
      { id: 'one' },
    ],
  });
  await expect.poll(() => positions(page)).toEqual(['50% 50%', '50% 100%']);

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
  await page.addInitScript(() => {
    const seen: string[] = [];
    const fronts = new Set<string>();
    // oxlint-disable-next-line visor/comments
    // Taken before the test's clock replaces it, so every frame the screen draws gets looked at.
    const nextFrame = requestAnimationFrame.bind(window);

    Object.assign(window, { unloaded: seen, fronts });

    const check = () => {
      for (const slide of document.querySelectorAll('.slide')) {
        if (Number(getComputedStyle(slide).opacity) === 0) continue;

        for (const image of slide.querySelectorAll('img')) {
          const style = getComputedStyle(image);

          if (style.display === 'none' || style.visibility !== 'visible') continue;

          if (!image.complete || image.naturalWidth === 0) {
            seen.push(image.getAttribute('src') ?? '(none)');
          }
        }
      }

      const front = document.querySelector('.slide.is-front .photo')?.getAttribute('src');

      if (front) fronts.add(front);

      nextFrame(check);
    };

    nextFrame(check);
  });
  // oxlint-disable-next-line visor/comments
  // Noon where the tests run, so the night clock stays away.
  await page.clock.install({ time: new Date('2026-11-11T12:00:05') });
  frame.push('photos', fixturePhotos(5, 'album', ['one', 'missing-a', 'slow-b']));
  await openFrame();
  await photoShown(page);

  const fronts = (): Promise<string[]> => page.evaluate(() => [...Reflect.get(window, 'fronts')]);

  // oxlint-disable-next-line visor/comments
  // Loads take real time, so the frame's moves on a turn at a time until the slow photo has had its.
  await expect
    .poll(async () => {
      await page.clock.runFor(5000);

      return fronts();
    })
    .toContain('/api/frame/photos/slow-b');
  expect(await fronts()).not.toContain('/api/frame/photos/missing-a');
  expect(await page.evaluate(() => (window as unknown as { unloaded: string[] }).unloaded)).toEqual(
    [],
  );
});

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

  await expect
    .poll(() => panels(page))
    .toEqual([
      { blur: 'none', opacity: '0.74' },
      { blur: 'none', opacity: '0.74' },
    ]);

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

  const { panelOpacity: _opacity, panelBlur: _blur, ...older } = DEFAULT_FRAME_LAYOUT;

  frame.push('layout', older);
  await expect
    .poll(() => panels(page))
    .toEqual([
      { blur: 'none', opacity: '0.74' },
      { blur: 'none', opacity: '0.74' },
    ]);
});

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

  const hour = new Date().getUTCHours();
  const at = (shift: number) => `${String((hour + shift + 24) % 24).padStart(2, '0')}:00`;

  frame.push('night', { start: at(-1), end: at(1) });

  const night = page.locator('.voice.is-docked.is-night');

  await expect(night).toBeVisible();
  expect(await night.evaluate((panel) => getComputedStyle(panel).backdropFilter)).toBe('none');
  expect(await night.evaluate((panel) => getComputedStyle(panel, '::before').content)).toBe('none');
});
