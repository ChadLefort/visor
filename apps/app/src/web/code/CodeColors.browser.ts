import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

import { codeBackend } from './code-backend.fixture';

// oxlint-disable-next-line visor/comments -- test page serves no syntax worker
// No syntax worker is served here, so any color in the editor came from the server.

const serve = (page: Page, theme?: string) =>
  fakeBackend(
    page,
    codeBackend({
      files: ['README.md'],
      file: (_path, search) => ({
        text: '# Test Chambers\n',
        highlight: {
          language: 'markdown',
          theme: theme ?? search.get('theme'),
          background: '#1e1e1e',
          colors: ['#d4d4d4', '#569cd6'],
          lines: [[[15, 1]], []],
        },
      }),
    }),
  );

test('a file opens already in the colors the server gave it', async ({ page, openFixture }) => {
  await serve(page);
  await openFixture(new URL('./CodeLoading.fixture.tsx', import.meta.url));

  await expect(page.locator('.cm-line').first()).toHaveText('# Test Chambers');
  await expect(page.locator('.cm-line').first().locator('span')).toHaveCSS(
    'color',
    'rgb(86, 156, 214)',
  );
});

test("colors in another theme aren't used", async ({ page, openFixture }) => {
  await serve(page, 'solarized-light');
  await openFixture(new URL('./CodeLoading.fixture.tsx', import.meta.url));

  await expect(page.locator('.cm-line').first()).toHaveText('# Test Chambers');
  await expect(page.locator('.cm-line span[style]')).toHaveCount(0);
});
