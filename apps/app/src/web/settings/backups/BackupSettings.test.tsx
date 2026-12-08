/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { BackupsView } from '@visor/shared/profile/backups';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { backups, backupsBackend } from './backups.fixture';
import type { Answer } from './backups.fixture';
import { BackupSettings } from './BackupSettings';

const openBackups = async (options: { initial?: BackupsView; answer?: Answer } = {}) => {
  const backend = backupsBackend(options);
  const view = await renderWebComponent(<BackupSettings />, { handleRequest: backend.handle });

  await screen.findByRole('group', { name: 'Backups' });

  return { ...view, sent: backend.sent };
};

const rows = () => [...document.querySelectorAll('.settings-member')];

const dialog = (name: string | RegExp) => screen.findByRole('alertdialog', { name });

it('lists backups newest first, with why the last one was skipped', async () => {
  await openBackups();

  await waitFor(() => expect(rows()).toHaveLength(2));
  expect(rows()[0]?.textContent).toContain('Made by 0.1.0 (aaaaaaaaa) · Before update · 412 MB');
  expect(rows()[1]?.textContent).toContain('Made by an unknown build · Manual · 3 MB');
  expect(screen.getByText(/was skipped\. Under 1 GB of disk is free\./)).toBeTruthy();
});

it('the switch and Keep save on their own', async () => {
  const { user, sent } = await openBackups();

  await user.click(await screen.findByRole('button', { name: 'Increase Keep' }));
  await waitFor(() =>
    expect(sent).toContainEqual(['PUT /api/backups/settings', { beforeUpdates: true, keep: 4 }]),
  );

  const automatic = screen.getByRole('switch', { name: /Back up before each update/ });

  await waitFor(() => expect(automatic.hasAttribute('disabled')).toBe(false));
  await user.click(automatic);
  await waitFor(() =>
    expect(sent).toContainEqual(['PUT /api/backups/settings', { beforeUpdates: false, keep: 4 }]),
  );
  expect((automatic as HTMLInputElement).checked).toBe(false);
});

it('a refused backup says why in the dialog, and nothing restarts', async () => {
  const { user } = await openBackups({
    answer: (request) =>
      request.method === 'POST'
        ? Response.json(
            { error: 'Visor is already restarting for a backup or restore.', code: 'stale' },
            { status: 409 },
          )
        : undefined,
  });

  await user.click(await screen.findByRole('button', { name: 'Back up now' }));

  const asked = await dialog('Back up now?');

  await user.click(within(asked).getByRole('button', { name: 'Back up and restart' }));
  await within(asked).findByText('Visor is already restarting for a backup or restore.');
  expect(screen.queryByText(/Visor is restarting/)).toBeNull();
});

it('Restore names both builds and where what it replaces goes', async () => {
  const { user, sent } = await openBackups();

  await waitFor(() => expect(rows()).toHaveLength(2));
  await user.click(within(rows()[0] as HTMLElement).getByRole('button', { name: /^Restore/ }));

  const asked = await dialog(/^Restore the backup from/);

  expect(asked.textContent).toContain('made by 0.1.0 (aaaaaaaaa)');
  expect(asked.textContent).toContain('running 0.2.0 (bbbbbbbbb) now');
  expect(asked.textContent).toContain('sign-ins, linked instances and certificates');
  expect(asked.textContent).toContain('~/.visor-backups/replaced-<time>');
  await user.click(within(asked).getByRole('button', { name: 'Restore and restart' }));
  await waitFor(() =>
    expect(sent).toContainEqual([
      'POST /api/backups/20261120-090000-aaaaaaaaa/restore',
      { bootId: 'first-start' },
    ]),
  );
});

it('a failed delete shows its error once; opened again, the dialog starts clean', async () => {
  let refuse = true;

  const { user } = await openBackups({
    answer: (request) => {
      if (request.method !== 'DELETE' || !refuse) return undefined;

      refuse = false;

      return Response.json({ error: 'The disk said no.' }, { status: 500 });
    },
  });

  const remove = async () => {
    await waitFor(() => expect(rows()).toHaveLength(2));
    await user.click(within(rows()[1] as HTMLElement).getByRole('button', { name: /^Delete/ }));

    return dialog(/^Delete the backup from/);
  };

  const first = await remove();

  await user.click(within(first).getByRole('button', { name: 'Delete backup' }));
  await within(first).findByText('The disk said no.');
  await user.click(within(first).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());

  const again = await remove();

  expect(within(again).queryByText('The disk said no.')).toBeNull();
  await user.click(within(again).getByRole('button', { name: 'Delete backup' }));
  await waitFor(() => expect(rows()).toHaveLength(1));
});

it('a backend that cannot restart says what backups need', async () => {
  await openBackups({ initial: { ...backups, available: false, backups: [] } });

  await screen.findByText(
    'Backups need the Visor app, or a backend started with bun run backend:start.',
  );
  expect(screen.queryByRole('button', { name: 'Back up now' })).toBeNull();
});

it("a restart that couldn't drain shows why, and the page doesn't wait on it", async () => {
  await openBackups({
    initial: {
      ...backups,
      restarting: true,
      error: 'Backend could not restart safely. Check its logs before trying again.',
    },
  });

  await screen.findByText('Backend could not restart safely.', { exact: false });
  expect(screen.queryByText(/Visor is restarting/)).toBeNull();
  expect(screen.getByRole('button', { name: 'Back up now' }).hasAttribute('disabled')).toBe(false);
});

it('labels pre-upgrade backups as kept and warns of a missed upgrade backup once', async () => {
  const missed = {
    action: 'backup' as const,
    outcome: 'skipped' as const,
    at: '2026-11-20T09:00:00.000Z',
    message: 'Under 1 GB of disk is free.',
  };

  await openBackups({
    initial: {
      ...backups,
      last: missed,
      missedUpgradeBackup: missed,
      backups: [{ ...backups.backups[0], made: 'upgrade' }],
    },
  });

  await waitFor(() =>
    expect(rows()[0]?.textContent).toContain(
      'Made by 0.1.0 (aaaaaaaaa) · Before data upgrade · Kept until deleted · 412 MB',
    ),
  );
  expect(document.querySelectorAll('.settings-notice')).toHaveLength(1);
  expect(
    screen.getByText(
      /There is no backup from before the data upgrade at .* Under 1 GB of disk is free\./,
    ),
  ).toBeTruthy();
});

it('keeps the missed-upgrade warning when in-app backups are unavailable', async () => {
  await openBackups({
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

  await screen.findByText(
    /There is no backup from before the data upgrade at .* the backup failed\. Disk full\./,
  );
});
