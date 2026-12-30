import type { Locator } from '@playwright/test';

import { expect, FRAME_SCREEN, test, wake } from '../testing/frame.fixture';
import { fixtureTheme } from '../testing/sections.fixture';

test.use(FRAME_SCREEN);

const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16)).join(', ')})`;

const style = (locator: Locator, property: 'color' | 'backgroundColor') =>
  locator.evaluate((element, name) => getComputedStyle(element)[name], property);

for (const id of ['github-light', 'dracula'] as const) {
  test(`follows Visor's theme live: ${id}`, async ({ page, frame, openFrame }) => {
    await openFrame();
    await wake(page);

    const active = page.locator('.active');
    const card = page.locator('.card.needs');
    const title = page.locator('.need-title').first();
    const primary = page.getByRole('button', { name: 'Start Publish' });

    await expect.poll(() => style(active, 'backgroundColor')).toBe(rgb('#1b1f24'));

    const theme = fixtureTheme(id);

    frame.push('theme', theme);

    await expect.poll(() => style(active, 'backgroundColor')).toBe(rgb(theme.tokens.bg ?? ''));
    expect(await style(card, 'backgroundColor')).toBe(rgb(theme.tokens.panel ?? ''));
    expect(await style(title, 'color')).toBe(rgb(theme.tokens.text ?? ''));
    expect(await style(primary, 'backgroundColor')).toBe(rgb(theme.tokens.accent ?? ''));
    expect(await style(primary, 'color')).toBe(rgb(theme.tokens['on-accent'] ?? ''));

    await page.getByRole('button', { name: 'Back to photos' }).tap();

    const clock = page.locator('.clock-card');

    expect(await style(clock, 'color')).toBe(rgb(theme.tokens.text ?? ''));

    const ground = await clock.evaluate((element) => {
      const before = getComputedStyle(element, '::before');

      return { color: before.backgroundColor, opacity: before.opacity };
    });

    expect(ground).toEqual({ color: rgb(theme.tokens['bg-solid'] ?? ''), opacity: '0.74' });
  });
}
