import type { Page } from '@playwright/test';
import {
  type Appearance,
  DEFAULT_APPEARANCE,
  parseAppearance,
} from '@visor/shared/appearance/themes';
import { expect, fakeBackend, test as base } from '@visor/testing/browser.fixture';

type AppearanceState = {
  appearance: Appearance;
  writes: number;
  requests: number;
  saveBarrier?: Promise<void>;
  rejectSave: boolean;
  initialBarrier?: Promise<void>;
};

// The appearance the page loads first and saves widths to, holding answers at the test's barriers.
const appearanceBackend = () => {
  const state: AppearanceState = {
    appearance: DEFAULT_APPEARANCE,
    writes: 0,
    requests: 0,
    saveBarrier: undefined,
    rejectSave: false,
    initialBarrier: undefined,
  };

  const handleRequest = async (request: Request) => {
    const path = new URL(request.url).pathname;

    if (path === '/fixture-appearance') {
      const barrier = state.initialBarrier;

      state.initialBarrier = undefined;
      await barrier;

      return Response.json(state.appearance);
    }

    if (path !== '/api/appearance') return;

    const next = parseAppearance(await request.json());

    if (!next) return Response.json({ error: 'Invalid appearance' }, { status: 400 });

    const barrier = state.saveBarrier;
    const rejected = state.rejectSave;

    state.saveBarrier = undefined;
    state.rejectSave = false;
    state.requests += 1;
    await barrier;

    if (rejected) return Response.json({ error: 'Fixture save rejected' }, { status: 503 });

    state.appearance = next;
    state.writes += 1;

    return Response.json(state.appearance);
  };

  return { state, handleRequest };
};

type Side = 'navigation' | 'details';

const divider = (page: Page, side: Side, sheet = false) =>
  page.locator(`${sheet ? '.side-sheet ' : '.app-shell '}.sidebar-resize[data-side="${side}"]`);

export const width = async (page: Page, side: Side, sheet = false) =>
  Number(await divider(page, side, sheet).getAttribute('aria-valuenow'));

export const waitWidth = (page: Page, side: Side, expected: number, sheet = false) =>
  expect(divider(page, side, sheet)).toHaveAttribute('aria-valuenow', String(expected));

export const waitSaved = (page: Page) =>
  expect(page.locator('.app-shell')).toHaveAttribute('data-saving', '0');

export const focus = (page: Page, side: Side) => divider(page, side).focus();

export const resetNavigation = (page: Page) => divider(page, 'navigation').dblclick();

export const openSheet = async (page: Page, title: string) => {
  await page.locator(`[aria-label="Open ${title}"]`).click();
  await expect(page.locator('.side-sheet-overlay:not([data-entering]) .side-sheet')).toBeVisible();
};

export const closeSheet = async (page: Page, title: string) => {
  await page.locator(`[aria-label="Close ${title}"]`).click();
  await expect(page.locator('.side-sheet')).toHaveCount(0);
};

export const toggleZen = (page: Page) => page.locator('#zen').click();

export const viewport = (page: Page, viewportWidth: number, phone = false) =>
  page.setViewportSize({ width: viewportWidth, height: phone ? 844 : 900 });

const resizeControls = (page: Page, state: AppearanceState) => {
  const resetAndSave = async () => {
    const writesBefore = state.writes;

    await waitSaved(page);
    await resetNavigation(page);
    await expect.poll(() => state.writes).toBe(writesBefore + 1);
    await waitSaved(page);
  };

  // Drags a divider by `delta` with the mouse; it saves once, when the drag ends.
  const drag = async (side: Side, delta: number, sheet = false) => {
    await waitSaved(page);

    const writesBefore = state.writes;
    const box = await divider(page, side, sheet).boundingBox();

    if (!box) throw new Error('Missing divider.');

    const x = box.x + box.width / 2;
    const y = box.y + 80;

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + delta, y);
    expect(state.writes).toBe(writesBefore);
    await page.mouse.up();
    await expect.poll(() => state.writes).toBe(writesBefore + 1);
    await waitSaved(page);
  };

  const refreshAppearance = async (navigation: number) => {
    state.appearance = { ...state.appearance, sidebarWidths: { navigation, details: 416 } };

    const refresh = page.locator('#refresh');
    const before = await refresh.getAttribute('data-refreshes');

    await refresh.click();
    await expect(refresh).not.toHaveAttribute('data-refreshes', before ?? '');
    // The widths take the refreshed appearance on the frames after.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  };

  return { resetAndSave, drag, refreshAppearance };
};

/**
 * The browser test for the sidebars' dividers: each opens the page at 1440px on an appearance
 * backend, with `resize` holding its state and the drags and refreshes that use it.
 */
export const test = base.extend<{
  resize: { state: AppearanceState } & ReturnType<typeof resizeControls>;
}>({
  resize: async ({ page, openFixture }, use) => {
    const { state, handleRequest } = appearanceBackend();

    await fakeBackend(page, handleRequest);
    await fakeBackend(page, handleRequest, '**/fixture-appearance');
    await viewport(page, 1440);
    await openFixture(new URL('./SidebarResize.fixture.tsx', import.meta.url));
    await waitWidth(page, 'navigation', 320);
    await use({ state, ...resizeControls(page, state) });
  },
});

export { expect };
