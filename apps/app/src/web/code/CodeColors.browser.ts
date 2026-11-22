import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

// The editor opens in the colors that came with the file rather than plain until the browser's own
// Shiki answers. No worker is served here, so the browser's never does: any color is the server's.

const FOLDER = '/repo/test-chambers';

// `theme` stands for colors worked out before this device's theme changed.
const serve = async (page: Page, theme?: string) => {
  await fakeBackend(page, (request) => {
    const { pathname, searchParams } = new URL(request.url);

    if (pathname === '/api/code/folders')
      return Response.json([
        {
          path: FOLDER,
          name: 'test-chambers',
          detail: 'Project',
          terminal: 'code-0123456789abcdef',
        },
      ]);

    if (pathname === '/api/code/tree')
      return Response.json({ files: [{ path: 'README.md' }], truncated: false });

    if (pathname === '/api/code/file')
      return Response.json({
        path: 'README.md',
        size: 16,
        text: '# Test Chambers\n',
        revision: 'r1',
        highlight: {
          language: 'markdown',
          theme: theme ?? searchParams.get('theme'),
          background: '#1e1e1e',
          colors: ['#d4d4d4', '#569cd6'],
          lines: [[[15, 1]], []],
        },
      });

    return undefined;
  });
};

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
