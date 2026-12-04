import type { Page } from '@playwright/test';
import type { BackupsView } from '@visor/shared/profile/backups';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

import { openSettingsLayout } from '../settings-layout.fixture';

const MB = 1024 ** 2;

const backups: BackupsView = {
  available: true,
  beforeUpdates: true,
  keep: 3,
  build: '0.2.0 (bbbbbbbbb)',
  bootId: 'first-start',
  restarting: false,
  last: {
    action: 'backup',
    outcome: 'skipped',
    at: '2026-11-20T09:00:00.000Z',
    message: 'Under 1 GB of disk is free.',
  },
  backups: [
    {
      name: '20261120-090000-aaaaaaaaa',
      made: 'update',
      build: '0.1.0 (aaaaaaaaa)',
      at: '2026-11-20T09:00:00.000Z',
      size: 412 * MB,
    },
    { name: '20261101-080000', made: 'manual', at: '2026-11-01T08:00:00.000Z', size: 3 * MB },
  ],
};

type Answer = (request: Request, pathname: string) => Response | undefined;

const openBackups = async (
  page: Page,
  openFixture: OpenFixture,
  sent: [string, unknown][],
  { initial = backups, answer }: { initial?: BackupsView; answer?: Answer } = {},
) => {
  let view = initial;

  await fakeBackend(page, async (request) => {
    const { pathname } = new URL(request.url);

    if (!pathname.startsWith('/api/backups')) return undefined;

    if (request.method !== 'GET') {
      sent.push([
        `${request.method} ${pathname}`,
        request.method === 'DELETE' ? null : await request.clone().json(),
      ]);
    }

    const refused = answer?.(request, pathname);

    if (refused) return refused;

    if (request.method === 'DELETE') {
      view = { ...view, backups: view.backups.filter((item) => !pathname.endsWith(item.name)) };
    } else if (request.method === 'PUT') view = { ...view, ...(await request.json()) };
    else if (request.method === 'POST') view = { ...view, bootId: 'next-start' };

    return Response.json(view);
  });
  await openSettingsLayout(page, openFixture, 'backups', 1280, 900);
  await expect(page.getByRole('group', { name: 'Backups' })).toBeVisible();
};

test('lists backups newest first, with why the last one was skipped', async ({
  page,
  openFixture,
}) => {
  await openBackups(page, openFixture, []);

  const rows = page.locator('.settings-member');

  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Made by 0.1.0 (aaaaaaaaa) · Before update · 412 MB');
  await expect(rows.nth(1)).toContainText('Made by an unknown build · Manual · 3 MB');
  await expect(page.getByText(/was skipped\. Under 1 GB of disk is free\./)).toBeVisible();
});

test('the switch and Keep save on their own', async ({ page, openFixture }) => {
  const sent: [string, unknown][] = [];

  await openBackups(page, openFixture, sent);
  await page.getByRole('button', { name: 'Increase Keep' }).click();
  await expect
    .poll(() => sent)
    .toContainEqual(['PUT /api/backups/settings', { beforeUpdates: true, keep: 4 }]);

  const automatic = page.getByRole('switch', { name: /Back up before each update/ });

  await automatic.click({ force: true });
  await expect(automatic).not.toBeChecked();
  await expect
    .poll(() => sent)
    .toContainEqual(['PUT /api/backups/settings', { beforeUpdates: false, keep: 4 }]);
});

test('Back up now confirms the restart, shows it, then reconnects to the new start', async ({
  page,
  openFixture,
}) => {
  const sent: [string, unknown][] = [];

  await openBackups(page, openFixture, sent);
  await page.getByRole('button', { name: 'Back up now' }).click();

  const dialog = page.getByRole('alertdialog', { name: 'Back up now?' });

  await expect(dialog.getByText(/stops replies that are running/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Back up and restart' }).click();
  await expect(page.getByText(/Visor is restarting/)).toBeVisible();
  expect(sent).toContainEqual(['POST /api/backups', { bootId: 'first-start' }]);
  await expect(page.getByRole('button', { name: 'Back up now' })).toBeEnabled();
  await expect(page.getByText(/Visor is restarting/)).toHaveCount(0);
});

test('a refused backup says why in the dialog, and nothing restarts', async ({
  page,
  openFixture,
}) => {
  await openBackups(page, openFixture, [], {
    answer: (request) =>
      request.method === 'POST'
        ? Response.json(
            { error: 'Visor is already restarting for a backup or restore.', code: 'stale' },
            { status: 409 },
          )
        : undefined,
  });
  await page.getByRole('button', { name: 'Back up now' }).click();

  const dialog = page.getByRole('alertdialog', { name: 'Back up now?' });

  await dialog.getByRole('button', { name: 'Back up and restart' }).click();
  await expect(
    dialog.getByText('Visor is already restarting for a backup or restore.'),
  ).toBeVisible();
  await expect(page.getByText(/Visor is restarting/)).toHaveCount(0);
});

test('Restore names both builds and where what it replaces goes', async ({ page, openFixture }) => {
  const sent: [string, unknown][] = [];

  await openBackups(page, openFixture, sent);
  await page
    .locator('.settings-member')
    .first()
    .getByRole('button', { name: /^Restore/ })
    .click();

  const dialog = page.getByRole('alertdialog', { name: /^Restore the backup from/ });

  await expect(dialog).toContainText('made by 0.1.0 (aaaaaaaaa)');
  await expect(dialog).toContainText('running 0.2.0 (bbbbbbbbb) now');
  await expect(dialog).toContainText('sign-ins, linked instances and certificates');
  await expect(dialog).toContainText('~/.visor-backups/replaced-<time>');
  await dialog.getByRole('button', { name: 'Restore and restart' }).click();
  await expect
    .poll(() => sent)
    .toContainEqual([
      'POST /api/backups/20261120-090000-aaaaaaaaa/restore',
      { bootId: 'first-start' },
    ]);
});

test('a failed delete shows its error once; opened again, the dialog starts clean', async ({
  page,
  openFixture,
}) => {
  let refuse = true;

  await openBackups(page, openFixture, [], {
    answer: (request) => {
      if (request.method !== 'DELETE' || !refuse) return undefined;

      refuse = false;

      return Response.json({ error: 'The disk said no.' }, { status: 500 });
    },
  });

  const remove = () =>
    page
      .locator('.settings-member')
      .nth(1)
      .getByRole('button', { name: /^Delete/ })
      .click();

  await remove();

  const dialog = page.getByRole('alertdialog', { name: /^Delete the backup from/ });

  await dialog.getByRole('button', { name: 'Delete backup' }).click();
  await expect(dialog.getByText('The disk said no.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await remove();
  await expect(dialog.getByText('The disk said no.')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Delete backup' }).click();
  await expect(page.locator('.settings-member')).toHaveCount(1);
});

test('a backend that cannot restart says what backups need', async ({ page, openFixture }) => {
  await openBackups(page, openFixture, [], {
    initial: { ...backups, available: false, backups: [] },
  });
  await expect(
    page.getByText('Backups need the Visor app, or a backend started with bun run backend:start.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back up now' })).toHaveCount(0);
});

test("a restart that couldn't drain shows why, and the page doesn't wait on it", async ({
  page,
  openFixture,
}) => {
  await openBackups(page, openFixture, [], {
    initial: {
      ...backups,
      restarting: true,
      error: 'Backend could not restart safely. Check its logs before trying again.',
    },
  });
  await expect(page.getByText('Backend could not restart safely.', { exact: false })).toBeVisible();
  await expect(page.getByText(/Visor is restarting/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Back up now' })).toBeEnabled();
});

test('labels pre-upgrade backups as kept and shows a persistent missed-upgrade warning without duplicating last', async ({
  page,
  openFixture,
}) => {
  const missed = {
    action: 'backup' as const,
    outcome: 'skipped' as const,
    at: '2026-11-20T09:00:00.000Z',
    message: 'Under 1 GB of disk is free.',
  };

  await openBackups(page, openFixture, [], {
    initial: {
      ...backups,
      last: missed,
      missedUpgradeBackup: missed,
      backups: [
        {
          name: '20261120-090000-aaaaaaaaa',
          made: 'upgrade',
          build: '0.1.0 (aaaaaaaaa)',
          at: '2026-11-20T09:00:00.000Z',
          size: 412 * MB,
        },
      ],
    },
  });

  await expect(page.locator('.settings-member').first()).toContainText(
    'Made by 0.1.0 (aaaaaaaaa) · Before data upgrade · Kept until deleted · 412 MB',
  );
  await expect(page.locator('.settings-notice')).toHaveCount(1);
  await expect(
    page.getByText(
      /There is no backup from before the data upgrade at .* Under 1 GB of disk is free\./,
    ),
  ).toBeVisible();
});

test('keeps the missed-upgrade warning visible even when in-app backups are unavailable', async ({
  page,
  openFixture,
}) => {
  await openBackups(page, openFixture, [], {
    initial: {
      ...backups,
      available: false,
      backups: [],
      missedUpgradeBackup: {
        action: 'backup',
        outcome: 'failed',
        at: '2026-11-20T09:00:00.000Z',
        message: 'Disk full.',
      },
    },
  });

  await expect(
    page.getByText(
      /There is no backup from before the data upgrade at .* the backup failed\. Disk full\./,
    ),
  ).toBeVisible();
});
