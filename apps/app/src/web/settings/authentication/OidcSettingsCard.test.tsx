/** @vitest-environment happy-dom */
import { expect, it, mock } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { OidcStatus } from '@visor/shared/oidc';
import { renderComponent } from '@visor/testing/render.fixture';

import { OidcSettingsCard } from './OidcSettingsCard';

const CONFIGURED_UNLINKED: OidcStatus = {
  configured: true,
  enabled: false,
  linked: false,
  preset: 'google',
  displayName: 'Google',
  issuerUrl: 'https://accounts.google.com',
  clientId: 'google-client-id',
  hasClientSecret: true,
  scopes: ['openid', 'profile', 'email'],
  boundEmail: null,
  boundSubject: null,
  boundAt: null,
};

const LINKED_STATUS: OidcStatus = {
  ...CONFIGURED_UNLINKED,
  linked: true,
  enabled: true,
  boundEmail: 'owner@example.com',
  boundSubject: 'sub-123',
  boundAt: 1_700_000_000_000,
};

it('auto-fills preset defaults, shows the copyable Redirect URI and password fallback note, and saves config', async () => {
  let savedBody: unknown;
  const onChanged = mock(async () => {});

  const { user } = renderComponent(<OidcSettingsCard onChanged={onChanged} />, {
    handleRequest: async (request) => {
      if (new URL(request.url).pathname === '/api/auth/oidc' && request.method === 'PUT') {
        savedBody = await request.json();

        return Response.json(CONFIGURED_UNLINKED);
      }
    },
  });

  expect(screen.getByText(/local password always remains available as a fallback/i)).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>('Redirect URI').value).toEndWith(
    '/api/auth/oidc/callback',
  );

  // Switch preset from Authentik to Google, verifying only one swatch renders in the trigger.
  const trigger = screen.getByRole('button', { name: /identity provider/i });

  expect(trigger.querySelectorAll('.oidc-preset-swatch')).toHaveLength(1);
  await user.click(trigger);
  await user.click(await screen.findByRole('option', { name: 'Google' }));
  expect(trigger.querySelectorAll('.oidc-preset-swatch')).toHaveLength(1);

  expect(screen.getByLabelText<HTMLInputElement>('Display name').value).toBe('Google');
  expect(screen.getByLabelText<HTMLInputElement>('Issuer URL').value).toBe(
    'https://accounts.google.com',
  );

  // Enable switch stays disabled until linked.
  expect(screen.getByRole<HTMLInputElement>('switch').disabled).toBe(true);

  await user.type(screen.getByLabelText('Client ID'), 'google-client-id');
  await user.click(screen.getByRole('button', { name: 'Save settings' }));

  expect(await screen.findByText('Single sign-on settings saved.')).toBeTruthy();
  expect(savedBody).toEqual({
    preset: 'google',
    displayName: 'Google',
    issuerUrl: 'https://accounts.google.com',
    clientId: 'google-client-id',
    scopes: ['openid', 'profile', 'email'],
    enabled: false,
  });
  expect(screen.getByRole('button', { name: 'Connect & link account' })).toBeTruthy();
  expect(onChanged).toHaveBeenCalledTimes(1);
});

it('requires a tenant issuer URL for the Microsoft preset instead of prefilling /common/v2.0', async () => {
  const { user } = renderComponent(<OidcSettingsCard />);

  await user.click(screen.getByRole('button', { name: /identity provider/i }));
  await user.click(await screen.findByRole('option', { name: 'Microsoft' }));

  const issuer = screen.getByLabelText<HTMLInputElement>('Issuer URL');

  expect(issuer.value).toBe('');
  expect(issuer.placeholder).toBe('https://login.microsoftonline.com/<tenant-id>/v2.0');

  await user.type(issuer, 'https://login.microsoftonline.com/common/v2.0');
  await user.type(screen.getByLabelText('Client ID'), 'ms-client-id');

  expect(screen.getByRole('button', { name: 'Save settings' }).hasAttribute('disabled')).toBe(true);
  expect(screen.getByText(/Microsoft Entra requires a concrete tenant GUID/i)).toBeTruthy();
});

it('surfaces oidcReturn feedback, clears it via router callback, unlinks, and removes the provider with confirmation', async () => {
  const onChanged = mock(async () => {});
  const onClearOidcReturn = mock(() => {});

  const { user, rerender } = renderComponent(
    <OidcSettingsCard
      oidc={LINKED_STATUS}
      oidcReturn="linked"
      onClearOidcReturn={onClearOidcReturn}
      onChanged={onChanged}
    />,
    {
      handleRequest: async (request) => {
        const path = new URL(request.url).pathname;

        if (path === '/api/auth/oidc/unlink') {
          return Response.json(CONFIGURED_UNLINKED);
        }

        if (path === '/api/auth/oidc' && request.method === 'DELETE') {
          return Response.json({
            configured: false,
            enabled: false,
            linked: false,
            preset: 'authentik',
            displayName: 'Authentik',
            issuerUrl: '',
            clientId: '',
            hasClientSecret: false,
            scopes: ['openid', 'profile', 'email'],
            boundEmail: null,
            boundSubject: null,
            boundAt: null,
          });
        }
      },
    },
  );

  expect(screen.getByText('Single sign-on account linked.')).toBeTruthy();
  expect(screen.getByText('owner@example.com')).toBeTruthy();
  await waitFor(() => {
    expect(onClearOidcReturn).toHaveBeenCalledTimes(1);
  });

  // Clearing the search param prop must keep the notice visible.
  rerender(
    <OidcSettingsCard
      oidc={LINKED_STATUS}
      oidcReturn={undefined}
      onClearOidcReturn={onClearOidcReturn}
      onChanged={onChanged}
    />,
  );
  expect(screen.getByText('Single sign-on account linked.')).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Unlink account' }));
  expect(await screen.findByText('Single sign-on account unlinked.')).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Remove provider' }));

  const dialog = await screen.findByRole('alertdialog');

  await user.click(
    Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Remove provider')!,
  );

  await waitFor(() => {
    expect(screen.getByText('Single sign-on provider removed.')).toBeTruthy();
  });
  expect(onChanged).toHaveBeenCalledTimes(2);
});
