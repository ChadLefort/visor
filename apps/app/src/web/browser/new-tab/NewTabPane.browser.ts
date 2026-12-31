import type { Page } from '@playwright/test';
import {
  expect,
  fakeBackend,
  keepScreen,
  movePane,
  test,
} from '@visor/testing/browser/browser.fixture';

import { newTabBackend } from './new-tab-backend.fixture';

declare global {
  interface Window {
    opened: string[];
    vimMode: (on: boolean) => void;
  }
}

type NewTabOptions = { width?: number; backend?: ReturnType<typeof newTabBackend> };

const open = async (
  page: Page,
  openFixture: (entry: URL) => Promise<void>,
  { width = 1180, backend = newTabBackend() }: NewTabOptions = {},
) => {
  await fakeBackend(page, backend.handleRequest);
  await page.setViewportSize({ width, height: 1000 });
  await openFixture(new URL('./NewTabPane.fixture.tsx', import.meta.url));
  await expect(page.getByRole('region', { name: 'Favorites' })).toBeVisible();
};

const field = (page: Page) => page.getByRole('textbox', { name: 'Search or enter an address' });
const focused = (page: Page) => page.locator(':focus');

test('Command+L goes to the field, and arrows walk the tiles by where they are', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await expect(page.getByRole('region', { name: 'Recent' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+l');
  await expect(field(page)).toBeFocused();

  await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText(/Pull requests/);
  await page.keyboard.press('ArrowRight');
  await expect(focused(page)).toHaveText(/Storybook/);
  await page.keyboard.press('ArrowUp');
  await expect(field(page)).toBeFocused();

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.opened)).toEqual(['https://git.aperture.test/pulls']);
});

test('Vim reaches every section and the panel, and j and k step rows', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await page.evaluate(() => window.vimMode(true));
  await expect(page.getByRole('region', { name: 'Recent' })).toBeVisible();
  await field(page).click();
  await page.keyboard.press('Escape');

  for (const name of ['Favorites', 'Proxied', 'Localhost', 'Recent']) {
    await page.keyboard.press('Control+j');
    await expect(page.getByRole('region', { name }).locator(':focus')).toBeAttached();
  }

  const row = (name: string) =>
    page.getByRole('region', { name: 'Recent' }).getByRole('button', { name, exact: true });

  await row('Chamber 1 docs.aperture.test/chamber/1').focus();
  await page.keyboard.press('j');
  await expect(row('Chamber 2 docs.aperture.test/chamber/2')).toBeFocused();
  await page.keyboard.press('k');
  await expect(row('Chamber 1 docs.aperture.test/chamber/1')).toBeFocused();

  for (const name of ['Localhost', 'Proxied', 'Favorites']) {
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('region', { name }).locator(':focus')).toBeAttached();
  }

  await page.keyboard.press('Control+k');
  await expect(field(page)).toBeFocused();

  await page.keyboard.press('Control+k');
  await expect(page.locator('.browser-toolbar :focus')).toBeAttached();

  await page.getByRole('button', { name: 'Customize' }).click();
  await field(page).click();
  await page.keyboard.press('Escape');
  await movePane(page, 'l');
  await expect(
    page.getByRole('region', { name: 'Customize new tab' }).locator(':focus'),
  ).toBeAttached();
});

test('nothing on the page moves when the servers arrive', async ({ page, openFixture }) => {
  const backend = newTabBackend();
  const sites = backend.holdSites();

  await open(page, openFixture, { backend });

  const favorites = page.getByRole('region', { name: 'Favorites' });
  const before = await favorites.boundingBox();

  await expect(page.getByRole('region', { name: 'Recent' })).toHaveCount(0);
  sites.resolve();
  await expect(page.getByRole('region', { name: 'Recent' })).toBeVisible();
  expect(await favorites.boundingBox()).toEqual(before);
});

const boxOf = async (page: Page, name: string) => {
  const box = await page.getByRole('region', { name, exact: true }).boundingBox();

  if (!box) throw new Error(`${name} isn't on the page.`);

  return box;
};

for (const { place, width } of [
  { place: 'beside the page', width: 1700 },
  { place: 'beside the page', width: 1180 },
  { place: 'above the page', width: 420 },
]) {
  test(`the panel sits ${place} at ${width}, with nothing past the edge`, async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture, { width });

    const before = await boxOf(page, 'Favorites');

    await page.getByRole('button', { name: 'Customize' }).click();

    const [panel, favorites] = await Promise.all([
      boxOf(page, 'Customize new tab'),
      boxOf(page, 'Favorites'),
    ]);

    if (width > 800) expect(panel.x).toBeGreaterThan(favorites.x + favorites.width);
    else expect(panel.y + panel.height).toBeLessThan(favorites.y);

    if (width === 1700) expect(favorites).toEqual(before);

    expect(
      await page.locator('.new-tab-scroll').evaluate((page) => page.scrollWidth - page.clientWidth),
    ).toBe(0);
    await keepScreen(page, `new-tab-customize-${width}`);
  });
}

test('a dragged section moves on the page', async ({ page, openFixture }) => {
  await open(page, openFixture);
  await page.getByRole('button', { name: 'Customize' }).click();
  await page
    .getByRole('row', { name: 'Recent' })
    .dragTo(page.getByRole('row', { name: 'Favorites' }), { targetPosition: { x: 40, y: 4 } });
  await expect(page.locator('.new-tab-group h2').first()).toHaveText('Recent');
});
