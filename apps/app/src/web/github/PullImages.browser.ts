// It proves real image loads and load errors through the server's proxy, and the fit at phone width.
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

import { githubImageSources } from '~/server/github/image-sources';
import { fetchGithubImage } from '~/server/github/images';

test.use({ viewport: { width: 390, height: 1600 } });

test('PR description and review screenshots load, reflow and recover after a failed source changes', async ({
  page,
  openFixture,
}) => {
  const sources: string[] = [];

  const image = await Bun.file(
    new URL('../../../../site/src/assets/screenshots/review.webp', import.meta.url),
  ).arrayBuffer();

  await fakeBackend(page, async (request) => {
    const url = new URL(request.url);

    if (url.pathname !== '/api/github/pulls/fixture/screenshots/1/image') return undefined;

    const original = url.searchParams.get('source') ?? '';

    const signed =
      original.replace(
        'https://github.com/user-attachments/assets/',
        'https://private-user-images.githubusercontent.com/123/456-',
      ) + '.png?jwt=server-only';

    const html = `<img src="${original.includes('/user-attachments/assets/') ? signed : original}">`;
    const resolved = githubImageSources(`![](${original})`, html).get(original);

    const result = await fetchGithubImage(resolved ?? '', request.signal, async (source) => {
      sources.push(source);

      if (source.endsWith('missing.png')) return new Response(null, { status: 404 });

      return new Response(image, { headers: { 'content-type': 'image/webp' } });
    });

    return new Response(result?.bytes ?? null, {
      status: result ? 200 : 404,
      headers: { 'content-type': result?.type ?? 'text/plain' },
    });
  });
  await openFixture(new URL('./PullImages.fixture.tsx', import.meta.url));

  const images = page.locator('.markdown-github-image');

  await expect(images).toHaveCount(3);
  await expect
    .poll(() =>
      images.evaluateAll((elements) =>
        elements.every(
          (element) =>
            element instanceof HTMLImageElement && element.complete && element.naturalWidth > 0,
        ),
      ),
    )
    .toBe(true);
  await expect(page.locator('body')).toContainText('Image unavailable: Private attachment');
  expect(sources).toHaveLength(4);
  expect(sources.every((source) => !source.includes('evil.test'))).toBe(true);
  expect(sources.some((source) => source.includes('jwt=server-only'))).toBe(true);
  expect(
    await page.evaluate(() => document.documentElement.outerHTML.includes('server-only')),
  ).toBe(false);
  await expect(page.locator('.markdown-image a')).toHaveAttribute(
    'href',
    'https://github.com/fixture/screenshots/pull/1',
  );
  await expect(page.locator('body')).toContainText('[Image not loaded: Blocked tracker]');
  expect(await page.evaluate('window.unsafe')).toBeFalsy();
  expect(
    await images.evaluateAll((elements) =>
      elements.every((element) => {
        const bounds = element.getBoundingClientRect();

        return (
          bounds.width > 0 &&
          bounds.left >= 0 &&
          bounds.right <= innerWidth &&
          Boolean(element.getAttribute('alt'))
        );
      }),
    ),
  ).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.getByRole('button').filter({ hasText: 'Replace failed image' }).click();
  await expect(page.locator('body')).not.toContainText('Image unavailable');
  await expect
    .poll(() =>
      page
        .locator('img[alt="Private attachment"]')
        .evaluate(
          (element) =>
            element instanceof HTMLImageElement && element.complete && element.naturalWidth > 0,
        ),
    )
    .toBe(true);
  expect(sources).toHaveLength(5);
});
