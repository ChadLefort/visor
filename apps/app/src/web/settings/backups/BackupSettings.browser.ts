import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

import { openSettingsLayout } from '../settings-layout.fixture';
import { backupsBackend } from './backups.fixture';

// oxlint-disable-next-line visor/comments -- Playwright's page clock
// The rest is in BackupSettings.test.tsx; this one runs the page's clock past a reconnect's wait.
test('Back up now confirms the restart, shows it, then reconnects to the new start', async ({
  page,
  openFixture,
}) => {
  const backend = backupsBackend();

  await page.clock.install();
  await fakeBackend(page, backend.handle);
  await openSettingsLayout(page, openFixture, 'backups', 1280, 900);
  await expect(page.getByRole('group', { name: 'Backups' })).toBeVisible();
  await page.getByRole('button', { name: 'Back up now' }).click();

  const dialog = page.getByRole('alertdialog', { name: 'Back up now?' });

  await expect(dialog.getByText(/stops replies that are running/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Back up and restart' }).click();
  await expect(page.getByText(/Visor is restarting/)).toBeVisible();
  expect(backend.sent).toContainEqual(['POST /api/backups', { bootId: 'first-start' }]);
  await page.clock.runFor(1500);
  await expect(page.getByRole('button', { name: 'Back up now' })).toBeEnabled();
  await expect(page.getByText(/Visor is restarting/)).toHaveCount(0);
});
