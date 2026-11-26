/** @vitest-environment happy-dom */
import { expect, it, mock } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';

import { TwoFactorCard } from './TwoFactorCard';

const SESSION = {
  authenticated: true,
  requiresAuth: true,
  owner: { id: 'owner-1', username: 'owner', name: 'Owner' },
};

it('explains that a password is required before setting up two-factor authentication', () => {
  renderComponent(<TwoFactorCard passwordConfigured={false} enabled={false} />);

  expect(screen.getByText(/set a password first/i)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /set up two-factor/i })).toBeNull();
});

it('guides through password confirmation, safe QR display, TOTP verification, and backup codes', async () => {
  const onChanged = mock(async () => {});

  const { user } = renderComponent(
    <TwoFactorCard passwordConfigured enabled={false} onChanged={onChanged} />,
    {
      handleRequest: async (request) => {
        const path = new URL(request.url).pathname;

        if (path === '/api/auth/two-factor/setup') {
          expect(await request.json()).toEqual({ password: 'my-current-password' });

          return Response.json({
            totpURI: 'otpauth://totp/Visor:owner?secret=JBSWY3DPEHPK3PXP',
            qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
            backupCodes: ['CODE-1111', 'CODE-2222'],
          });
        }

        if (path === '/api/auth/two-factor/verify-totp') {
          expect(await request.json()).toEqual({ code: '123456' });

          return Response.json(SESSION);
        }
      },
    },
  );

  await user.click(screen.getByRole('button', { name: 'Set up two-factor authentication' }));
  await user.type(screen.getByLabelText('Current password'), 'my-current-password');
  await user.click(screen.getByRole('button', { name: 'Continue' }));

  const qr = await screen.findByRole<HTMLImageElement>('img', { name: 'Authenticator QR code' });

  expect(qr.src).toStartWith('data:image/svg+xml;charset=utf-8,');
  expect(screen.getByLabelText<HTMLInputElement>('Setup key').value).toBe('JBSWY3DPEHPK3PXP');

  const codeInput = screen.getByLabelText<HTMLInputElement>('Confirmation code');

  expect(codeInput.autocomplete).toBe('one-time-code');
  expect(codeInput.hasAttribute('data-1p-ignore')).toBe(false);
  expect(codeInput.hasAttribute('data-bwignore')).toBe(false);

  await user.type(codeInput, '123456');
  await user.click(screen.getByRole('button', { name: 'Verify and enable' }));

  expect(await screen.findByText('CODE-1111')).toBeTruthy();
  expect(screen.getByText('CODE-2222')).toBeTruthy();
  expect(screen.getByText('Enabled')).toBeTruthy();
  expect(onChanged).toHaveBeenCalledTimes(1);

  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(screen.getByRole('button', { name: 'Regenerate backup codes' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Disable 2FA' })).toBeTruthy();
});

it('regenerates backup codes and disables 2FA with password confirmation', async () => {
  const onChanged = mock(async () => {});

  const { user } = renderComponent(
    <TwoFactorCard passwordConfigured enabled onChanged={onChanged} />,
    {
      handleRequest: async (request) => {
        const path = new URL(request.url).pathname;

        if (path === '/api/auth/two-factor/backup-codes') {
          return Response.json({ backupCodes: ['NEW-9999'] });
        }

        if (path === '/api/auth/two-factor/disable') {
          expect(await request.json()).toEqual({ password: 'my-current-password' });

          return Response.json({ disabled: true });
        }
      },
    },
  );

  await user.click(screen.getByRole('button', { name: 'Regenerate backup codes' }));
  await user.type(screen.getByLabelText('Current password'), 'my-current-password');
  await user.click(screen.getByRole('button', { name: 'Regenerate codes' }));
  expect(await screen.findByText('NEW-9999')).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Done' }));
  await user.click(screen.getByRole('button', { name: 'Disable 2FA' }));

  const dialog = await screen.findByRole('alertdialog');

  await user.type(screen.getByLabelText('Current password'), 'my-current-password');
  await user.click(
    Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Disable 2FA')!,
  );

  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Set up two-factor authentication' })).toBeTruthy();
  });
  expect(onChanged).toHaveBeenCalledTimes(1);
});
