import type { Page } from '@playwright/test';
import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import { stampedKeys } from '@visor/testing/browser.fixture';
import * as z from 'zod';

import {
  closeSheet,
  expect,
  focus,
  openSheet,
  resetNavigation,
  test,
  toggleZen,
  viewport,
  waitSaved,
  waitWidth,
  width,
} from './sidebar-resize-page.fixture';

const LAYOUT_KEY = 'visor:layout:preferences';

const LayoutSchema = z.object({
  state: z.object({
    sidebarWidths: z.object({ navigation: z.number().nullable(), details: z.number().nullable() }),
  }),
});

// The width this device keeps for a sidebar, null at its default.
const storedWidth = async (page: Page, side: 'navigation' | 'details') =>
  LayoutSchema.parse(
    JSON.parse((await page.evaluate((key) => localStorage.getItem(key), LAYOUT_KEY)) ?? 'null'),
  ).state.sidebarWidths[side];

const forgetWidths = (page: Page) =>
  page.evaluate((key) => localStorage.removeItem(key), LAYOUT_KEY);

const keepWidths = (page: Page, navigation: number, details: number) =>
  page.evaluate(
    ([key, value]) => localStorage.setItem(key, value),
    [LAYOUT_KEY, JSON.stringify({ state: { sidebarWidths: { navigation, details } }, version: 1 })],
  );

const sheetWidth = (page: Page, selector: string) =>
  page
    .locator(selector)
    .evaluate((element) => (element instanceof HTMLElement ? element.offsetWidth : 0));

test('resizes both dividers by pointer and the live keymap', async ({ page, resize }) => {
  const { drag } = resize;

  await drag('navigation', 40);
  await waitWidth(page, 'navigation', 360);
  await drag('details', -65);
  await waitWidth(page, 'details', 400);
  await page.keyboard.press('ArrowRight');
  await waitWidth(page, 'details', 376);
  await page.keyboard.press('Home');
  await waitWidth(page, 'details', 260);
  await page.keyboard.press('End');
  await waitWidth(page, 'details', 520);
  await drag('details', 2000);
  await waitWidth(page, 'details', 260);
  await drag('details', -2000);
  await waitWidth(page, 'details', 520);
  await focus(page, 'navigation');
  await page.keyboard.press('Home');
  await waitWidth(page, 'navigation', 220);
  await page.getByRole('button', { name: 'Remap' }).click();
  await focus(page, 'navigation');
  await page.keyboard.press('ArrowRight');
  expect(await width(page, 'navigation')).toBe(220);
  await page.keyboard.press('l');
  await waitWidth(page, 'navigation', 244);
  // A sequence that focus leaves halfway is gone, and its second key alone does nothing. Each pair
  // is stamped 10 ms apart, so only focus, never a busy machine's gap, can split it.
  let keys = await stampedKeys(page);

  await keys.type('g');
  await page.locator('button').first().focus();
  await focus(page, 'navigation');
  await keys.type('r');
  expect(await width(page, 'navigation')).toBe(244);
  keys = await stampedKeys(page);
  await keys.type('g');
  expect(await width(page, 'navigation')).toBe(244);
  await keys.type('r');
  await waitWidth(page, 'navigation', 268);
  await page.keyboard.press('ArrowLeft');
  await waitWidth(page, 'navigation', 244);
});

test('shares dragged sheet widths with desktop, storage and reloads', async ({ page, resize }) => {
  const { drag, state } = resize;

  await drag('navigation', -76);
  await drag('details', -185);
  await toggleZen(page);
  await openSheet(page, 'navigation');
  await waitWidth(page, 'navigation', 244, true);
  await drag('navigation', 116, true);
  await waitWidth(page, 'navigation', 360, true);
  expect(await sheetWidth(page, '.side-sheet')).toBe(360);
  expect(await sheetWidth(page, '.side-sheet .sidebar-rail')).toBe(60);
  await closeSheet(page, 'navigation');
  await openSheet(page, 'run details');
  await waitWidth(page, 'details', 520, true);
  await drag('details', 120, true);
  await waitWidth(page, 'details', 400, true);
  await closeSheet(page, 'run details');
  await toggleZen(page);
  await waitWidth(page, 'navigation', 360);
  await waitWidth(page, 'details', 400);
  expect(await storedWidth(page, 'navigation')).toBe(360);
  expect(await storedWidth(page, 'details')).toBe(400);
  expect(state.appearance.sidebarWidths).toEqual({ navigation: 360, details: 400 });
  await forgetWidths(page);
  await page.reload();
  await waitWidth(page, 'navigation', 360);
  await waitWidth(page, 'details', 400);
  await toggleZen(page);
  await openSheet(page, 'navigation');
  await waitWidth(page, 'navigation', 360, true);
  await closeSheet(page, 'navigation');
  await openSheet(page, 'run details');
  await waitWidth(page, 'details', 400, true);
  await closeSheet(page, 'run details');
  await toggleZen(page);
});

test('keeps the stored navigation width while collapsed, including in zen', async ({
  page,
  resize,
}) => {
  const collapse = page.locator('#collapse');

  const box = (selector: string) =>
    page.locator(selector).evaluate((element) => element.getBoundingClientRect().width);

  await resize.drag('navigation', 40);
  await waitWidth(page, 'navigation', 360);
  await collapse.click();
  await expect.poll(() => box('.desktop-ticket-sidebar')).toBe(60);
  expect(await box('.app-shell .sidebar-resize[data-side="navigation"]')).toBe(0);
  await toggleZen(page);
  await openSheet(page, 'navigation');
  await waitWidth(page, 'navigation', 360, true);
  await closeSheet(page, 'navigation');
  await toggleZen(page);
  await collapse.click();
  await waitWidth(page, 'navigation', 360);
});

test('fits desktop details around the conversation and hides them when too narrow', async ({
  page,
  resize,
}) => {
  const { drag } = resize;

  await drag('navigation', -76);
  await waitWidth(page, 'navigation', 244);
  await drag('details', -185);
  await waitWidth(page, 'details', 520);
  await viewport(page, 1000);
  await waitWidth(page, 'details', 336);
  expect(await page.locator('main').evaluate((main) => main.clientWidth)).toBeGreaterThanOrEqual(
    420,
  );
  await focus(page, 'navigation');
  await page.keyboard.press('End');
  await waitWidth(page, 'navigation', 480);
  await expect(page.locator('.run-workspace')).toHaveAttribute('data-details', 'hidden');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await viewport(page, 1440);
  await waitWidth(page, 'details', 520);
});

test('fits sheets to the viewport without persisting temporary limits', async ({
  page,
  resize,
}) => {
  const { drag, state } = resize;

  await drag('navigation', 160);
  await drag('details', -185);
  await toggleZen(page);
  await openSheet(page, 'navigation');
  await waitWidth(page, 'navigation', 480, true);

  const writesBeforeViewport = state.writes;

  await viewport(page, 800);
  await waitWidth(page, 'navigation', 320, true);
  expect(await storedWidth(page, 'navigation')).toBe(480);
  await closeSheet(page, 'navigation');
  await openSheet(page, 'run details');
  await waitWidth(page, 'details', 380, true);
  expect(await storedWidth(page, 'details')).toBe(520);
  await viewport(page, 390, true);
  await expect.poll(() => sheetWidth(page, '.side-sheet')).toBe(358);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await viewport(page, 1440);
  await waitWidth(page, 'details', 520, true);
  expect(state.writes).toBe(writesBeforeViewport);
  await closeSheet(page, 'run details');
  await toggleZen(page);
  await waitWidth(page, 'navigation', 480);
  await waitWidth(page, 'details', 520);
});

test('prefers saved appearance, migrates local widths and accepts linked refreshes', async ({
  page,
  resize,
}) => {
  const { state, resetAndSave, refreshAppearance } = resize;

  state.appearance = { ...state.appearance, sidebarWidths: { navigation: 378, details: 412 } };
  await page.reload();
  await waitWidth(page, 'navigation', 378);
  await waitWidth(page, 'details', 412);
  expect(state.appearance.sidebarWidths).toEqual({ navigation: 378, details: 412 });
  state.appearance = DEFAULT_APPEARANCE;
  // Widths this device kept go to the server when it has none of its own.
  await keepWidths(page, 352, 416);
  await page.reload();
  await waitWidth(page, 'navigation', 352);
  await waitWidth(page, 'details', 416);
  await expect.poll(() => state.appearance.sidebarWidths?.navigation).toBe(352);
  expect(state.appearance.sidebarWidths).toEqual({ navigation: 352, details: 416 });
  await waitSaved(page);
  await resetAndSave();
  await waitWidth(page, 'navigation', 320);
  await resetAndSave();
  await refreshAppearance(378);
  await waitWidth(page, 'navigation', 378);
});

for (const newerWidth of [320, 220])
  test(`preserves a newer width of ${newerWidth} while an older save settles`, async ({
    page,
    resize,
  }) => {
    const { state, resetAndSave, refreshAppearance } = resize;

    await resetAndSave();

    const older = Promise.withResolvers<void>();
    const newer = Promise.withResolvers<void>();
    const requestsBefore = state.requests;

    try {
      state.saveBarrier = older.promise;
      await resetNavigation(page);
      await expect.poll(() => state.requests).toBe(requestsBefore + 1);
      state.saveBarrier = newer.promise;

      if (newerWidth === 320) await resetNavigation(page);
      else {
        await focus(page, 'navigation');
        await page.keyboard.press('Home');
      }

      await waitWidth(page, 'navigation', newerWidth);
      older.resolve();
      await expect.poll(() => state.requests).toBe(requestsBefore + 2);
      await refreshAppearance(400);
      expect(await width(page, 'navigation')).toBe(newerWidth);
      newer.resolve();
      await waitSaved(page);
      await refreshAppearance(420);
      await waitWidth(page, 'navigation', 420);
    } finally {
      older.resolve();
      newer.resolve();
    }
  });

test('recovers from a failed width save on the next linked refresh', async ({ page, resize }) => {
  const { state, refreshAppearance } = resize;

  state.rejectSave = true;
  await resetNavigation(page);
  await expect(
    page.getByRole('alertdialog', { name: "Couldn't save the sidebar width" }),
  ).toContainText('Fixture save rejected');
  await waitSaved(page);
  await refreshAppearance(430);
  await waitWidth(page, 'navigation', 430);
});

test('waits for initial appearance before persisting local interaction', async ({
  page,
  resize,
}) => {
  const { state, refreshAppearance } = resize;
  const shell = page.locator('.app-shell');

  await refreshAppearance(430);
  await waitWidth(page, 'navigation', 430);

  const initialAppearance = Promise.withResolvers<void>();
  const requestsBeforeInitialLoad = state.requests;

  try {
    state.appearance = {
      theme: 'nord',
      custom: [],
      sidebarWidths: { navigation: 378, details: 412 },
    };
    state.initialBarrier = initialAppearance.promise;
    await page.goto(`${new URL(page.url()).pathname}?delayed-appearance=1`);
    await waitWidth(page, 'navigation', 430);
    await expect(shell).toHaveAttribute('data-loaded', 'false');
    await focus(page, 'navigation');
    await page.keyboard.press('Home');
    await waitWidth(page, 'navigation', 220);
    expect(await storedWidth(page, 'navigation')).toBe(220);
    expect(state.requests).toBe(requestsBeforeInitialLoad);
    initialAppearance.resolve();
    await expect(shell).toHaveAttribute('data-loaded', 'true');
    await waitWidth(page, 'navigation', 378);
    await waitWidth(page, 'details', 412);
    expect(state.requests).toBe(requestsBeforeInitialLoad);
    expect(state.appearance).toEqual({
      theme: 'nord',
      custom: [],
      sidebarWidths: { navigation: 378, details: 412 },
    });
    await refreshAppearance(400);
    await waitWidth(page, 'navigation', 400);
  } finally {
    initialAppearance.resolve();
  }
});
