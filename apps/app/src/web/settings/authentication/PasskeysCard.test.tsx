/** @vitest-environment happy-dom */
import { expect, it, mock } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import { renderComponent, restoreAfterTest } from '@visor/testing/render.fixture';

import { PasskeysCard } from './PasskeysCard';

const INITIAL_PASSKEY = {
  id: 'pk-1',
  name: 'MacBook Touch ID',
  deviceType: 'multiDevice',
  backedUp: true,
  createdAt: 1_700_000_000_000,
};

it('lists passkeys, renames inline, adds a new passkey via WebAuthn, and deletes with confirmation', async () => {
  const originalCredentials = navigator.credentials;

  const createCredential = mock(async () => ({
    id: 'pk-2',
    rawId: new Uint8Array([1, 2, 3]).buffer,
    type: 'public-key',
    authenticatorAttachment: 'platform',
    getClientExtensionResults: () => ({}),
    response: {
      clientDataJSON: new Uint8Array([4, 5]).buffer,
      attestationObject: new Uint8Array([6, 7]).buffer,
      getTransports: () => ['internal'],
    },
  }));

  Object.defineProperty(navigator, 'credentials', {
    configurable: true,
    value: { create: createCredential },
  });

  restoreAfterTest(() => {
    Object.defineProperty(navigator, 'credentials', {
      configurable: true,
      value: originalCredentials,
    });
  });

  const onChanged = mock(async () => {});

  const { user } = renderComponent(<PasskeysCard onChanged={onChanged} />, {
    handleRequest: async (request) => {
      const path = new URL(request.url).pathname;

      if (path === '/api/auth/passkey/list') {
        return Response.json({ passkeys: [INITIAL_PASSKEY] });
      }

      if (path === '/api/auth/passkey/pk-1' && request.method === 'PATCH') {
        const body = (await request.json()) as { name: string };

        return Response.json({ passkey: { ...INITIAL_PASSKEY, name: body.name } });
      }

      if (path === '/api/auth/passkey/register/options') {
        return Response.json({
          challenge: 'AQID',
          rp: { name: 'Visor', id: 'localhost' },
          user: { id: 'BAUG', name: 'owner', displayName: 'Owner' },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        });
      }

      if (path === '/api/auth/passkey/register/verify') {
        const body = (await request.json()) as { name?: string };

        return Response.json({
          passkey: {
            id: 'pk-2',
            name: body.name ?? null,
            deviceType: 'singleDevice',
            backedUp: false,
            createdAt: 1_710_000_000_000,
          },
        });
      }

      if (path === '/api/auth/passkey/pk-1' && request.method === 'DELETE') {
        return Response.json({ deleted: true });
      }
    },
  });

  expect(await screen.findByText('MacBook Touch ID')).toBeTruthy();
  expect(screen.getByText('Synced')).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Rename' }));

  const renameInput = screen.getByLabelText<HTMLInputElement>('Passkey name');

  await user.clear(renameInput);
  await user.type(renameInput, 'Studio Mac');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Studio Mac')).toBeTruthy();

  await user.type(screen.getByLabelText('Passkey name (optional)'), 'YubiKey');
  await user.click(screen.getByRole('button', { name: 'Add passkey' }));
  expect(await screen.findByText('YubiKey')).toBeTruthy();
  expect(createCredential).toHaveBeenCalledTimes(1);

  const removeButtons = screen.getAllByRole('button', { name: 'Remove' });

  await user.click(removeButtons[1]!);

  const dialog = await screen.findByRole('alertdialog');

  await user.click(
    Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Remove passkey')!,
  );

  await waitFor(() => {
    expect(screen.queryByText('Studio Mac')).toBeNull();
  });
  expect(onChanged).toHaveBeenCalledTimes(2);
});
