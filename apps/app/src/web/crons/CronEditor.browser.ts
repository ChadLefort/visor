import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

// A to-do's schedule chip loads the editor alone, so it must bring its own stylesheet.
test('the schedule editor is laid out by its own stylesheet', async ({ page, openFixture }) => {
  await fakeBackend(page, () =>
    Response.json({ error: 'No live services in this fixture' }, { status: 404 }),
  );
  await openFixture(new URL('./CronEditor.fixture.tsx', import.meta.url));

  // Its fields and its schedule sit side by side.
  await expect(page.locator('.cron-editor .form-modal-body')).toHaveCSS('display', 'grid');
});
