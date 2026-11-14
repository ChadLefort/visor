import type { Page } from '@playwright/test';
import { expect, type OpenFixture, test } from '@visor/testing/browser.fixture';

const FIXTURE = new URL('./Toasts.fixture.tsx', import.meta.url);

const open = async (page: Page, openFixture: OpenFixture) => {
  await openFixture(FIXTURE);
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
};

const saved = (page: Page) => page.getByRole('alertdialog', { name: "Couldn't save PROJ-7" });

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('shows at the top right, clear of the pinned bar', async ({ page, openFixture }) => {
    await open(page, openFixture);
    await page.getByRole('button', { name: 'Save', exact: true }).click();

    const [box, bar] = await Promise.all([
      saved(page).boundingBox(),
      page.locator('[data-topbar]').boundingBox(),
    ]);

    const width = page.viewportSize()?.width ?? 0;

    expect(box && bar && box.y - (bar.y + bar.height)).toBe(16);
    expect(box && Math.round(width - (box.x + box.width))).toBe(24);
    expect(box?.width).toBe(420);
  });

  test('F6 reaches the toasts and goes back; Escape closes one', async ({ page, openFixture }) => {
    await open(page, openFixture);

    const save = page.getByRole('button', { name: 'Save', exact: true });

    await save.click();
    await expect(saved(page)).toBeVisible();
    await save.focus();
    await page.keyboard.press('F6');
    await expect(page.locator('.toast-region:focus-within')).toBeAttached();
    await page.keyboard.press('F6');
    await expect(save).toBeFocused();
    await page.keyboard.press('F6');
    await page.keyboard.press('Shift+F6');
    await expect(save).toBeFocused();
    await page.keyboard.press('F6');
    await expect(page.locator('.toast-region:focus-within')).toBeAttached();
    await page.getByRole('alertdialog').focus();
    await page.keyboard.press('Escape');
    await expect(saved(page)).toHaveCount(0);
    // With the last one gone, focus goes back where it was.
    await expect(save).toBeFocused();
  });

  test('F6 from the toasts never leaves the page, and goes to the main content from nowhere', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(saved(page)).toBeVisible();
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

      window.addEventListener('keydown', (event) => {
        if (event.key === 'F6') document.body.dataset.f6 = String(event.defaultPrevented);
      });
    });
    await page.keyboard.press('F6');
    await expect(page.locator('.toast-region:focus-within')).toBeAttached();
    await page.keyboard.press('F6');
    await expect(page.locator('#main-content')).toBeFocused();
    await expect(page.locator('body')).toHaveAttribute('data-f6', 'true');
  });

  test('waits while the pointer is on a toast', async ({ page, openFixture }) => {
    await page.clock.install();
    await open(page, openFixture);
    await page.getByRole('button', { name: 'Dismiss' }).click();

    const dismissed = page.getByRole('alertdialog', { name: 'Dismissed PROJ-8' });

    await dismissed.hover();
    await page.clock.runFor(10_000);
    await expect(dismissed).toBeVisible();
    await page.mouse.move(10, 400);
    await page.clock.runFor(5000);
    await expect(dismissed).toHaveCount(0);
  });

  test('shows over a dialog and closes without closing it', async ({ page, openFixture }) => {
    await open(page, openFixture);
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('button', { name: 'Save in dialog' }).click();
    await saved(page).getByRole('button', { name: 'Close' }).click();
    await expect(saved(page)).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Edit PROJ-7' })).toBeVisible();
  });

  test('runs along the foot of a phone, newest at the bottom', async ({ page, openFixture }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, openFixture);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('button', { name: 'Dismiss' }).click();

    const dismissed = page.getByRole('alertdialog', { name: 'Dismissed PROJ-8' });

    await expect(dismissed).toBeVisible();

    const [newest, older] = await Promise.all([dismissed.boundingBox(), saved(page).boundingBox()]);

    expect(newest && Math.round(844 - (newest.y + newest.height))).toBe(12);
    expect(newest && [Math.round(newest.x), Math.round(newest.width)]).toEqual([12, 366]);
    expect(newest && older && older.y < newest.y).toBe(true);
    // With the keyboard up, iOS shrinks only the visual viewport; the toasts rise above it.
    await page.evaluate(() =>
      document.documentElement.style.setProperty('--visual-viewport-height', '500px'),
    );
    await expect
      .poll(async () =>
        Math.round(((await dismissed.boundingBox())?.y ?? 0) + (newest?.height ?? 0)),
      )
      .toBe(488);
    // And above a bar pinned to the foot, which the app measures.
    await page.evaluate(() =>
      document.documentElement.style.setProperty('--toast-inset-bottom', '100px'),
    );
    await expect
      .poll(async () =>
        Math.round(((await dismissed.boundingBox())?.y ?? 0) + (newest?.height ?? 0)),
      )
      .toBe(388);
    // Its action and close are full touch targets.
    expect(
      (await saved(page).getByRole('button', { name: 'Try again' }).boundingBox())?.height,
    ).toBe(44);
  });
});

// With motion on, as the owner has it: a toast coming or going never swallows a click.
test('clicks land while toasts come and go', async ({ page, openFixture }) => {
  await open(page, openFixture);

  const raise = page.getByRole('button', { name: 'Count and raise' });
  const close = page.getByRole('button', { name: 'Count and close' });

  // Each press raises a toast, so every press after the first lands the moment one arrives.
  for (let press = 0; press < 3; press += 1) await raise.click();

  await expect(page.locator('output')).toHaveText('3');
  await expect(page.getByRole('alertdialog')).toHaveCount(3);

  // The newest is nearest the top right edge.
  const [newest, oldest] = await Promise.all([
    page.getByRole('alertdialog', { name: 'Counted PROJ-3' }).boundingBox(),
    page.getByRole('alertdialog', { name: 'Counted PROJ-1' }).boundingBox(),
  ]);

  expect(newest && oldest && newest.y < oldest.y).toBe(true);

  // Each press closes the newest, so every press after the first lands the moment one leaves.
  for (let press = 0; press < 3; press += 1) await close.click();

  await expect(page.locator('output')).toHaveText('6');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  // Nothing on the page takes part in a view transition (the root always names itself).
  expect(
    await page.evaluate(() =>
      [...document.body.querySelectorAll('*')].some(
        (element) => getComputedStyle(element).viewTransitionName !== 'none',
      ),
    ),
  ).toBe(false);
});
