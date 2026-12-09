import { visit } from '../demo.fixture';
import { OUTSIDE_CONTAINER, VISUAL } from './capture.fixture';
import { capture, captureDialog, expect, nextRun, test } from './screen.fixture';

test.skip(!VISUAL, OUTSIDE_CONTAINER);

test('the Crons', async ({ page }) => {
  await visit(page, '/bot');

  await expect(page.getByRole('heading', { name: 'Morning briefing' })).toBeVisible();
  await capture(page, 'one-dark-crons.png', [nextRun(page)]);
});

test('the cron editor', async ({ page }) => {
  await visit(page, '/bot');
  await page.getByRole('button', { name: 'Edit Weekend dependency review' }).click();

  const dialog = page.getByRole('dialog');

  await captureDialog(page, 'one-dark-cron-editor.png', [dialog.getByText(/visor-demo-/)]);
});

for (const [section, ready] of [
  ['persona', 'Persona'],
  ['connectors', 'Connectors'],
  ['heartbeat', 'Heartbeat'],
] as const) {
  test(`the Bot's ${section}`, async ({ page }) => {
    await visit(page, `/bot/${section}`);

    await expect(
      page.getByRole('navigation', { name: 'Bot sections' }).getByRole('link', { name: ready }),
    ).toHaveAttribute('aria-current', 'page');
    await capture(page, `one-dark-bot-${section}.png`);
  });
}
