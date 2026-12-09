import type { Page } from '@playwright/test';
import { FRAME_OWNER_COOKIE } from '@visor/testing/frame/frame-shots';

import { expect, FRAME_SCREEN, photoShown, test } from './testing/frame.fixture';

test.use(FRAME_SCREEN);

const signIn = (page: Page, origin: string) =>
  page.context().addCookies([{ ...FRAME_OWNER_COOKIE, url: origin }]);

test('shows the frame to a signed-in owner, with no pairing', async ({ page, frame }) => {
  await signIn(page, frame.origin);
  await page.goto(frame.url);
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();
  await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
});

test('asks a browser without a session to sign in to Visor, coming back here', async ({
  page,
  frame,
}) => {
  await page.goto(frame.url);

  const signInLink = page.getByRole('link', { name: 'Sign in to Visor' });

  await expect(signInLink).toBeVisible();
  await expect(signInLink).toHaveAttribute('href', '/?return=%2Fframe%2F');
  await expect(
    page.getByText('Setting up a wall frame? Pair it from Visor, Settings, Frame.'),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: /Pair this frame/ })).toHaveCount(0);
});

test.describe('in a kiosk', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (Linux; Android 6.0.1; PF1007L Build/MOB31T; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/106.0.5249.126 Safari/537.36',
  });

  test('asks to be paired, not to sign in', async ({ page, frame }) => {
    await page.goto(frame.url);
    await expect(
      page.getByRole('heading', { name: 'Pair this frame from Visor, Settings, Frame' }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in to Visor' })).toHaveCount(0);
  });
});

// oxlint-disable-next-line visor/comments -- only a browser lays out the page
// stage.test.ts holds the fit for each window size; this proves the page applies one.
test.describe('in a window of another shape', () => {
  const [width, height] = [390, 844];

  test.use({ viewport: { width, height } });

  test('fits the whole frame into the window, letterboxed, with no scrolling', async ({
    page,
    frame,
  }) => {
    await signIn(page, frame.origin);
    await page.goto(frame.url);
    await photoShown(page);

    const stage = await page
      .locator('#root')
      .evaluate((root) => root.getBoundingClientRect().toJSON());

    const scale = Math.min(width / 1280, height / 800);

    expect(stage.width).toBeCloseTo(1280 * scale, 0);
    expect(stage.height).toBeCloseTo(800 * scale, 0);
    expect(stage.x).toBeCloseTo((width - 1280 * scale) / 2, 0);
    expect(stage.y).toBeCloseTo((height - 800 * scale) / 2, 0);

    const scrolls = await page.evaluate(() => ({
      x: document.documentElement.scrollWidth > window.innerWidth,
      y: document.documentElement.scrollHeight > window.innerHeight,
    }));

    expect(scrolls).toEqual({ x: false, y: false });

    await page.getByRole('button', { name: 'Show today' }).tap();
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
  });
});
