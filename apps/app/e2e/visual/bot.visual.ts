import type { Page } from '@playwright/test';

import { visit } from '../demo.fixture';
import { OUTSIDE_CONTAINER, VISUAL } from './capture.fixture';
import { capture, captureDialog, expect, test } from './screen.fixture';

test.skip(!VISUAL, OUTSIDE_CONTAINER);

// When a cron runs next is on the server's real clock.
const nextRun = (page: Page) => page.getByText(/^Next [A-Z][a-z]{2} \d/);

test('the Crons', async ({ page }) => {
  await visit(page, '/bot');

  await expect(page.getByRole('heading', { name: 'Morning briefing' })).toBeVisible();
  await capture(page, 'one-dark-crons.png', [nextRun(page)]);
});

test('the cron editor', async ({ page }) => {
  await visit(page, '/bot');
  await page.getByRole('button', { name: 'Edit Weekend dependency review' }).click();

  const dialog = page.getByRole('dialog');

  // oxlint-disable-next-line visor/comments
  // Its scripts directory is under the demo's temporary HOME.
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
