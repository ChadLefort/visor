/** @vitest-environment happy-dom */
import { expect, it, mock } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import { OIDC_CALLBACK_PATH } from '@visor/shared/auth/auth';
import { EMPTY_OIDC_STATUS } from '@visor/shared/auth/oidc';
import type { OidcStatus } from '@visor/shared/auth/oidc';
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

it('auto-fills preset defaults, shows the copyable Redirect URI, and saves config', async () => {
  let savedBody: unknown;
  const onChanged = mock(async () => {});

  const { user } = renderComponent(<OidcSettingsCard passwordConfigured onChanged={onChanged} />, {
    handleRequest: async (request) => {
      if (new URL(request.url).pathname === '/api/auth/oidc' && request.method === 'PUT') {
        savedBody = await request.json();

        return Response.json(CONFIGURED_UNLINKED);
      }
    },
  });

  expect(screen.getByLabelText<HTMLInputElement>('Redirect URI').value).toEndWith(
    OIDC_CALLBACK_PATH,
  );

  const trigger = screen.getByRole('button', { name: /identity provider/i });

  expect(trigger.textContent).toContain('Authentik');
  await user.click(trigger);
  await user.click(await screen.findByRole('option', { name: 'Google' }));
  expect(trigger.textContent).toContain('Google');

  expect(screen.getByLabelText<HTMLInputElement>('Display name').value).toBe('Google');
  expect(screen.getByLabelText<HTMLInputElement>('Issuer URL').value).toBe(
    'https://accounts.google.com',
  );

  expect(screen.getByRole<HTMLInputElement>('switch').disabled).toBe(true);

  await user.type(screen.getByLabelText('Client ID'), 'google-client-id');
  expect(screen.getByRole('button', { name: 'Save settings' }).hasAttribute('disabled')).toBe(true);
  await user.type(screen.getByLabelText('Current password'), 'fixture-owner-password');
  await user.click(screen.getByRole('button', { name: 'Save settings' }));

  expect(await screen.findByRole('status')).toBeTruthy();
  expect(savedBody).toEqual({
    preset: 'google',
    displayName: 'Google',
    issuerUrl: 'https://accounts.google.com',
    clientId: 'google-client-id',
    scopes: ['openid', 'profile', 'email'],
    enabled: false,
    password: 'fixture-owner-password',
  });
  expect(screen.getByRole('button', { name: 'Connect & link account' })).toBeTruthy();
  expect(onChanged).toHaveBeenCalledTimes(1);
});

it('surfaces Zod field validation errors for invalid URLs and Microsoft multi-tenant issuers', async () => {
  const { user } = renderComponent(<OidcSettingsCard passwordConfigured />);

  await user.click(screen.getByRole('button', { name: /identity provider/i }));
  await user.click(await screen.findByRole('option', { name: 'Microsoft' }));

  const issuer = screen.getByLabelText<HTMLInputElement>('Issuer URL');

  expect(issuer.value).toBe('');
  expect(issuer.placeholder).toBe('https://login.microsoftonline.com/<tenant-id>/v2.0');

  await user.type(issuer, 'not-a-url');
  expect(screen.getByText(/https issuer URL/i)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Save settings' }).hasAttribute('disabled')).toBe(true);

  await user.clear(issuer);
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
      passwordConfigured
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
          return Response.json(EMPTY_OIDC_STATUS);
        }
      },
    },
  );

  expect(screen.getByRole('status').textContent).toBe('Single sign-on account linked.');
  expect(screen.getByText('owner@example.com')).toBeTruthy();
  await waitFor(() => {
    expect(onClearOidcReturn).toHaveBeenCalledTimes(1);
  });

  rerender(
    <OidcSettingsCard
      passwordConfigured
      oidc={LINKED_STATUS}
      oidcReturn={undefined}
      onClearOidcReturn={onClearOidcReturn}
      onChanged={onChanged}
    />,
  );
  expect(screen.getByRole('status').textContent).toBe('Single sign-on account linked.');

  await user.click(screen.getByRole('button', { name: 'Unlink account' }));
  await waitFor(() => {
    expect(screen.getByRole('status').textContent).toBe('Single sign-on account unlinked.');
  });

  await user.click(screen.getByRole('button', { name: 'Remove provider' }));

  const dialog = await screen.findByRole('alertdialog');

  await user.click(within(dialog).getByRole('button', { name: 'Remove provider' }));

  await waitFor(() => {
    expect(screen.getByRole('status').textContent).toBe('Single sign-on provider removed.');
  });
  expect(onChanged).toHaveBeenCalledTimes(2);
});

it('links with the password the owner typed, and waits for a password to exist at all', async () => {
  let linkBody: unknown;

  const { user, rerender } = renderComponent(
    <OidcSettingsCard passwordConfigured oidc={CONFIGURED_UNLINKED} />,
    {
      handleRequest: async (request) => {
        if (new URL(request.url).pathname === '/api/auth/oidc/link/start') {
          linkBody = await request.json();

          return Response.json(
            { code: 'incorrect-password', error: 'Password is incorrect.' },
            { status: 401 },
          );
        }
      },
    },
  );

  await user.type(screen.getByLabelText('Current password'), 'fixture-owner-password');
  await user.click(screen.getByRole('button', { name: 'Connect & link account' }));

  expect(await screen.findByText('Password is incorrect.')).toBeTruthy();
  expect(linkBody).toEqual({ password: 'fixture-owner-password' });

  rerender(<OidcSettingsCard passwordConfigured={false} oidc={CONFIGURED_UNLINKED} />);

  expect(screen.getByText('Set a password first to connect single sign-on.')).toBeTruthy();
  expect(
    screen.getByRole('button', { name: 'Connect & link account' }).hasAttribute('disabled'),
  ).toBe(true);
});
