import { expect, test } from '@visor/testing/browser/browser.fixture';

// Stays in Chrome: it needs the window's own history across a full page load, and real wheels.

test('a two-finger swipe goes back past a full page load, like switching instances', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./DesktopHistory.fixture.tsx', import.meta.url), {
    path: '/',
    search: '?from=first',
    styles: false,
  });
  await expect(page.locator('main')).toBeAttached();
  await page.evaluate(() => location.assign('/?from=second'));
  await page.waitForURL('/?from=second');
  await expect(page.locator('main')).toBeAttached();
  await page.mouse.move(200, 200);

  // Not awaited: the event that goes back starts a load, and Chrome never answers it.
  for (let step = 0; step < 12; step++) void page.mouse.wheel(-40, 0).catch(() => undefined);

  await expect(page).toHaveURL('/?from=first');
});

test('a swipe back over code scrolls it first, then goes back once the code is at its start', async ({
  page,
  openFixture,
}) => {
  await page.clock.install();
  await openFixture(new URL('./DesktopHistory.fixture.tsx', import.meta.url), {
    path: '/',
    search: '?from=chat',
    styles: false,
  });
  await expect(page.locator('main')).toBeAttached();
  await page.evaluate(() => location.assign('/?from=code'));
  await page.waitForURL('/?from=code');

  const code = page.locator('pre');

  await code.evaluate((element) => element.scrollTo({ left: 200 }));
  await code.hover();

  // oxlint-disable-next-line react-doctor/async-await-in-loop -- A gesture's wheel events arrive one after another.
  for (let step = 0; step < 12; step++) await page.mouse.wheel(-40, 0);

  await expect.poll(() => code.evaluate((element) => element.scrollLeft)).toBe(0);
  await expect(page).toHaveURL('/?from=code');

  // oxlint-disable-next-line visor/comments -- DesktopHistory's gesture gap, kept in another module
  // Past the quiet spell after which DesktopHistory takes the next wheel as a new gesture.
  await page.clock.runFor(300);

  for (let step = 0; step < 12; step++) void page.mouse.wheel(-40, 0).catch(() => undefined);

  await expect(page).toHaveURL('/?from=chat');
});

test('a swipe back goes through the editor’s files before it leaves the page', async ({
  page,
  openFixture,
}) => {
  await page.clock.install();
  await openFixture(new URL('./DesktopHistory.fixture.tsx', import.meta.url), {
    path: '/',
    search: '?from=chat',
    styles: false,
  });
  await expect(page.locator('main')).toBeAttached();
  await page.evaluate(() => location.assign('/?from=files'));
  await page.waitForURL('/?from=files');
  await expect(page.locator('output')).toHaveText('1 files behind');
  await page.mouse.move(200, 200);

  // oxlint-disable-next-line react-doctor/async-await-in-loop -- A gesture's wheel events arrive one after another.
  for (let step = 0; step < 12; step++) await page.mouse.wheel(-40, 0);

  await expect(page.locator('output')).toHaveText('0 files behind');
  await expect(page).toHaveURL('/?from=files');
  await page.clock.runFor(300);

  for (let step = 0; step < 12; step++) void page.mouse.wheel(-40, 0).catch(() => undefined);

  await expect(page).toHaveURL('/?from=chat');
});
