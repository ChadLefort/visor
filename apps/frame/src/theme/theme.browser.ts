import type { Locator } from '@playwright/test';

import { expect, FRAME_SCREEN, photoShown, test } from '../testing/frame.fixture';
import { fixtureTheme } from '../testing/sections.fixture';

test.use(FRAME_SCREEN);

const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16)).join(', ')})`;

const channels = (color: string) => (color.match(/\d+(?:\.\d+)?/g) ?? []).slice(0, 3).map(Number);

const luminance = (color: string) => {
  const [red = 0, green = 0, blue = 0] = channels(color).map((value) => {
    const share = value / 255;

    return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

const contrast = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);

  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
};

const style = (locator: Locator, property: 'color' | 'backgroundColor') =>
  locator.evaluate((element, name) => getComputedStyle(element)[name], property);

for (const id of ['github-light', 'dracula'] as const)
  test(`follows Visor's theme live: ${id}`, async ({ page, frame, openFrame }) => {
    await openFrame();
    await photoShown(page);
    await page.getByRole('button', { name: 'Show today' }).tap();

    const active = page.locator('.active');
    const card = page.locator('.card.needs');
    const title = page.locator('.need-title').first();
    const primary = page.getByRole('button', { name: 'Start Publish' });

    // One Dark first, from the built-in defaults.
    await expect.poll(() => style(active, 'backgroundColor')).toBe(rgb('#1b1f24'));

    const theme = fixtureTheme(id);

    frame.push('theme', theme);

    await expect.poll(() => style(active, 'backgroundColor')).toBe(rgb(theme.tokens.bg ?? ''));
    expect(await style(card, 'backgroundColor')).toBe(rgb(theme.tokens.panel ?? ''));
    expect(await style(title, 'color')).toBe(rgb(theme.tokens.text ?? ''));
    expect(await style(primary, 'backgroundColor')).toBe(rgb(theme.tokens.accent ?? ''));

    // Text still reads on its ground.
    expect(
      contrast(await style(title, 'color'), await style(card, 'backgroundColor')),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrast(await style(primary, 'color'), await style(primary, 'backgroundColor')),
    ).toBeGreaterThanOrEqual(3);

    // The idle widgets sit on the theme's ground over the photo.
    await page.getByRole('button', { name: 'Back to photos' }).tap();

    const clock = page.locator('.clock-card');

    expect(await style(clock, 'color')).toBe(rgb(theme.tokens.text ?? ''));

    // Its ground is the theme's, at the owner's panel opacity (74% by default).
    const ground = await clock.evaluate((element) => {
      const before = getComputedStyle(element, '::before');

      return { color: before.backgroundColor, opacity: before.opacity };
    });

    expect(ground).toEqual({ color: rgb(theme.tokens['bg-solid'] ?? ''), opacity: '0.74' });
  });

test('keeps the night clock near black in a light theme, with text that reads', async ({
  page,
  frame,
  openFrame,
}) => {
  await openFrame();
  frame.push('theme', fixtureTheme('github-light'));

  // Night from an hour ago to an hour from now, in the page's time zone (UTC in tests).
  const hour = new Date().getUTCHours();
  const at = (shift: number) => `${String((hour + shift + 24) % 24).padStart(2, '0')}:00`;

  frame.push('night', { start: at(-1), end: at(1) });

  const night = page.locator('.idle.is-night');

  await expect(night).toBeVisible();
  expect(await style(night, 'backgroundColor')).toBe('rgb(0, 0, 0)');
  expect(
    contrast(await style(page.locator('.night-time'), 'color'), 'rgb(0, 0, 0)'),
  ).toBeGreaterThanOrEqual(4.5);
});
