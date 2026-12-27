import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

test.beforeEach(async ({ page, openFixture }) => {
  await fakeBackend(page, () =>
    Response.json({ error: 'No live services in this fixture' }, { status: 404 }),
  );
  await openFixture(new URL('./CronEditor.fixture.tsx', import.meta.url));
});

test('the schedule editor is laid out by its own stylesheet', async ({ page }) => {
  await expect(page.locator('.cron-editor .form-modal-body')).toHaveCSS('display', 'grid');
});

test("its fields are large enough on a phone that it doesn't zoom", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveCSS('font-size', '16px');
});
