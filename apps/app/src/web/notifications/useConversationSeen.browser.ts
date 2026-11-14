import type { Page } from '@playwright/test';
import { backendCaughtUp, expect, fakeBackend, test } from '@visor/testing/browser.fixture';

// Resolves once the page has drawn past the two frames the hook waits for a painted conversation,
// and every request it started then has reached the fake backend.
const settled = async (page: Page) => {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
        ),
      ),
  );
  await backendCaughtUp(page);
};

// Opens the page on a backend that answers each view as seen, and returns the views it sent.
const open = async (
  page: Page,
  openFixture: (entry: URL, options: { styles: boolean }) => Promise<void>,
) => {
  const views: unknown[] = [];

  await fakeBackend(page, async (request) => {
    if (new URL(request.url).pathname !== '/api/conversations/seen') return;

    const view = await request.json();

    views.push(view);

    return Response.json({ ...view, viewed: true });
  });
  await openFixture(new URL('./ConversationSeen.fixture.tsx', import.meta.url), { styles: false });
  await expect.poll(() => page.evaluate('Boolean(window.fixture)')).toBe(true);

  return views;
};

test('only a painted, visible conversation in the focused window acknowledges its finished response', async ({
  page,
  openFixture,
}) => {
  const views = await open(page, openFixture);

  await page.evaluate('fixture.finish("first"); fixture.focus(true)');
  await settled(page);
  expect(views).toEqual([]);

  await page.evaluate('fixture.focus(false); fixture.open()');
  await settled(page);
  expect(views).toEqual([]);
  await page.evaluate('fixture.visible(false); fixture.focus(true)');
  await settled(page);
  expect(views).toEqual([]);
  await page.evaluate('fixture.visible(true)');
  await expect.poll(() => views.length).toBe(1);
  expect(views[0]).toEqual({ key: 'chat-owner', completion: 'first' });

  await page.evaluate('fixture.finish("second")');
  await expect.poll(() => views.length).toBe(2);
  expect(views[1]).toEqual({ key: 'chat-owner', completion: 'second' });

  await page.evaluate('fixture.hide(true)');
  await settled(page);
  await page.evaluate('fixture.finish("third")');
  await settled(page);
  expect(views).toHaveLength(2);
  await page.evaluate('fixture.hide(false)');
  await expect.poll(() => views.length).toBe(3);
  expect(views[2]).toEqual({ key: 'chat-owner', completion: 'third' });
});

test('waits out the skeleton, and a framed instance needs no focus of its own', async ({
  page,
  openFixture,
}) => {
  const views = await open(page, openFixture);

  await page.evaluate(
    'fixture.load(true); fixture.finish("first"); fixture.focus(true); fixture.open()',
  );
  await settled(page);
  expect(views).toEqual([]);
  await page.evaluate('fixture.load(false)');
  await expect.poll(() => views.length).toBe(1);

  await page.evaluate('fixture.focus(false); fixture.frame(); fixture.finish("second")');
  await expect.poll(() => views.length).toBe(2);
  expect(views[1]).toEqual({ key: 'chat-owner', completion: 'second' });
});
