import type { Page } from '@playwright/test';
import { autoTheme } from '@visor/shared/appearance/themes';
import type { Scheme } from '@visor/shared/appearance/themes';

import { expect, test, visit } from './demo.fixture';

const background = () =>
  getComputedStyle(document.documentElement).getPropertyValue('--bg-solid').trim();

const dropAppScripts = (page: Page) => page.route(/\.js(\?|$)/, (route) => route.abort());

for (const scheme of ['dark', 'light'] satisfies Scheme[]) {
  const other = scheme === 'dark' ? 'light' : 'dark';

  test(`nobody's pick draws a ${scheme} system's theme before the app's scripts run`, async ({
    page,
  }) => {
    await dropAppScripts(page);
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/');
    expect(await page.evaluate(background)).toBe(autoTheme(scheme).palette.bg);

    await page.unrouteAll();
    await page.emulateMedia({ colorScheme: other });
    await visit(page, '/');
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('visor:themes:cache')))
      .toContain('--bg-solid');

    await dropAppScripts(page);
    await page.emulateMedia({ colorScheme: scheme });
    await page.reload();
    expect(await page.evaluate(background)).toBe(autoTheme(scheme).palette.bg);
  });
}
