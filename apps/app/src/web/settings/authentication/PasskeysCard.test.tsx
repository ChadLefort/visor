/** @vitest-environment happy-dom */
import { expect, it, mock } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { PasskeySummary } from '@visor/shared/auth';
import { renderComponent, restoreAfterTest } from '@visor/testing/render.fixture';

import { PasskeysCard } from './PasskeysCard';

const INITIAL_PASSKEY: PasskeySummary = {
  id: 'pk-1',
  name: 'MacBook Touch ID',
  deviceType: 'multiDevice',
  backedUp: true,
  createdAt: 1_700_000_000_000,
};

it('lists passkeys, renames inline, adds a new passkey via WebAuthn, and deletes with confirmation', async () => {
  const originalPublicKey = globalThis.PublicKeyCredential;
  const originalCredentials = navigator.credentials;

  Object.defineProperty(globalThis, 'PublicKeyCredential', {
    configurable: true,
    value: class FakePublicKeyCredential {},
  });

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
    Object.defineProperty(globalThis, 'PublicKeyCredential', {
      configurable: true,
      value: originalPublicKey,
    });

    Object.defineProperty(navigator, 'credentials', {
      configurable: true,
      value: originalCredentials,
    });
  });

  const onChanged = mock(async () => {});
  let stored: PasskeySummary[] = [INITIAL_PASSKEY];

  const { user } = renderComponent(<PasskeysCard onChanged={onChanged} />, {
    handleRequest: async (request) => {
      const path = new URL(request.url).pathname;

      if (path === '/api/auth/passkey/list') {
        return Response.json({ passkeys: stored });
      }

      if (path === '/api/auth/passkey/pk-1' && request.method === 'PATCH') {
        const body = (await request.json()) as { name: string };
        const updated = { ...INITIAL_PASSKEY, name: body.name };

        stored = stored.map((item) => (item.id === 'pk-1' ? updated : item));

        return Response.json({ passkey: updated });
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

        const created: PasskeySummary = {
          id: 'pk-2',
          name: body.name ?? null,
          deviceType: 'singleDevice',
          backedUp: false,
          createdAt: 1_710_000_000_000,
        };

        stored = [created, ...stored];

        return Response.json({ passkey: created });
      }

      if (path === '/api/auth/passkey/pk-1' && request.method === 'DELETE') {
        stored = stored.filter((item) => item.id !== 'pk-1');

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

it('hides passkey registration and explains hostname requirement when unavailable on an IP host', async () => {
  renderComponent(<PasskeysCard available={false} />, {
    handleRequest: async (request) => {
      if (new URL(request.url).pathname === '/api/auth/passkey/list') {
        return Response.json({ passkeys: [] });
      }
    },
  });

  const status = await screen.findByRole('status');

  expect(status.textContent).toContain('localhost');
  expect(status.textContent).toContain('127.0.0.1');
  expect(screen.queryByRole('button', { name: 'Add passkey' })).toBeNull();
});

it('explains how to configure the reverse-proxy hostname when the browser origin is not in passkeyOrigins', async () => {
  renderComponent(<PasskeysCard available passkeyOrigins={['https://visor-cake.local:3141']} />, {
    handleRequest: async (request) => {
      if (new URL(request.url).pathname === '/api/auth/passkey/list') {
        return Response.json({ passkeys: [] });
      }
    },
  });

  const status = await screen.findByRole('status');

  expect(status.textContent).toContain('Settings → Instances');
  expect(status.textContent).toContain('PUBLIC_ORIGIN');
  expect(screen.queryByRole('button', { name: 'Add passkey' })).toBeNull();
});
