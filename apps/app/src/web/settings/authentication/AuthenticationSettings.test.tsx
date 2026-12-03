/** @vitest-environment happy-dom */
import { expect, it, mock } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@visor/shared/auth/auth';
import type { AuthenticationMetadata } from '@visor/shared/auth/auth';
import { renderComponent, testQueryClient } from '@visor/testing/render.fixture';
import { useState } from 'react';

import { SESSION_KEY } from '~/web/data/query-keys';

import type { OidcReturnState } from '../routes';
import { AuthenticationSettings } from './AuthenticationSettings';

const local: AuthenticationMetadata = {
  passwordConfigured: false,
  localTrust: 'enabled',
  authSource: 'trusted-local',
};

const groupByLegend = (name: string) => within(screen.getByRole('group', { name }));

it('keeps additional sign-in methods collapsed and reports local-app status', () => {
  renderComponent(<AuthenticationSettings metadata={local} />);

  const signIn = groupByLegend('Sign-in');

  expect(signIn.getByText('Not configured')).toBeTruthy();
  expect(signIn.getByText('On for this app')).toBeTruthy();
  expect(signIn.getByText('Local app')).toBeTruthy();

  const toggle = screen.getByRole('button', { name: /manage 2fa, passkeys and sso/i });

  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(groupByLegend('Device sign-in').getByRole('note')).toBeTruthy();
});

it('keeps controls disconnected until real callbacks are supplied and uses a non-query new-password form', () => {
  renderComponent(<AuthenticationSettings metadata={local} />);

  const passwordInput = screen.getByLabelText<HTMLInputElement>('New password');

  expect(passwordInput.disabled).toBe(true);
  expect(passwordInput.autocomplete).toBe('new-password');
  expect(passwordInput.minLength).toBe(PASSWORD_MIN_LENGTH);
  expect(passwordInput.maxLength).toBe(PASSWORD_MAX_LENGTH);
  expect(passwordInput.name).toBe('');
  expect(passwordInput.closest('form')?.getAttribute('method')).toBe('post');

  const deviceGroup = groupByLegend('Device sign-in');

  expect(deviceGroup.getByRole<HTMLInputElement>('checkbox').disabled).toBe(true);
  expect(screen.getByText('Password setup is unavailable.')).toBeTruthy();
  expect(deviceGroup.getByText('Device sign-in controls are unavailable.')).toBeTruthy();
});

it("tells password managers the owner's username beside a new password", () => {
  const queryClient = testQueryClient();

  queryClient.setQueryData(SESSION_KEY, {
    authenticated: true,
    requiresAuth: true,
    owner: { id: 'fixture-owner', username: 'fixture.owner', name: 'Fixture Owner' },
  });
  renderComponent(<AuthenticationSettings metadata={local} />, { queryClient });

  const form = screen.getByLabelText<HTMLInputElement>('New password').closest('form');
  const username = form?.querySelector<HTMLInputElement>('input[autocomplete="username"]');

  expect(username?.value).toBe('fixture.owner');
  expect(username?.hidden).toBe(true);
});

it('never calls metadata, password or revocation callbacks just by rendering and requires explicit sign-out confirmation', () => {
  const refresh = mock(async () => local);
  const setPassword = mock(async (_password: string) => {});
  const revoke = mock(async () => {});

  renderComponent(
    <AuthenticationSettings
      metadata={local}
      onRefreshMetadata={refresh}
      onSetPassword={setPassword}
      onRevokeLocalTrust={revoke}
    />,
  );

  expect(screen.getByLabelText<HTMLInputElement>('New password').disabled).toBe(false);

  const deviceGroup = groupByLegend('Device sign-in');
  const confirmation = deviceGroup.getByRole<HTMLInputElement>('checkbox');

  expect(confirmation.disabled).toBe(false);
  expect(confirmation.checked).toBe(false);
  expect(
    deviceGroup.getByRole<HTMLButtonElement>('button', { name: 'Turn off device sign-in' })
      .disabled,
  ).toBe(true);
  expect(refresh).not.toHaveBeenCalled();
  expect(setPassword).not.toHaveBeenCalled();
  expect(revoke).not.toHaveBeenCalled();
});

it('treats missing metadata as unavailable and does not offer a revocation action against an unknown Mac state', () => {
  const refresh = mock(async () => local);
  const setPassword = mock(async (_password: string) => {});
  const revoke = mock(async () => {});

  renderComponent(
    <AuthenticationSettings
      onRefreshMetadata={refresh}
      onSetPassword={setPassword}
      onRevokeLocalTrust={revoke}
    />,
  );

  expect(screen.getByRole('status').textContent).toContain('Sign-in details are unavailable');
  expect(screen.queryByText('Not configured')).toBeNull();
  expect(screen.getByLabelText<HTMLInputElement>('New password').disabled).toBe(true);
  expect(screen.queryByRole('group', { name: 'Device sign-in' })).toBeNull();
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Refresh' }).disabled).toBe(false);
  expect(refresh).not.toHaveBeenCalled();
  expect(setPassword).not.toHaveBeenCalled();
  expect(revoke).not.toHaveBeenCalled();
});

it('offers a current-password change with recovery commands independent of local device sign-in', () => {
  const change = mock(async (_current: string, _next: string) => {});

  renderComponent(
    <AuthenticationSettings
      metadata={{ passwordConfigured: true, localTrust: 'unavailable', authSource: 'password' }}
      onChangePassword={change}
    />,
  );

  const signIn = groupByLegend('Sign-in');

  expect(signIn.getByText('Configured')).toBeTruthy();
  expect(signIn.getByText('Unavailable')).toBeTruthy();

  const passwordGroup = groupByLegend('Change password');
  const current = passwordGroup.getByLabelText<HTMLInputElement>('Current password');
  const next = passwordGroup.getByLabelText<HTMLInputElement>('New password');
  const confirm = passwordGroup.getByLabelText<HTMLInputElement>('Confirm new password');

  expect(current.autocomplete).toBe('current-password');
  expect(next.autocomplete).toBe('new-password');
  expect(confirm.autocomplete).toBe('new-password');
  expect(current.hasAttribute('data-bwignore')).toBe(false);
  expect(next.hasAttribute('data-bwignore')).toBe(false);
  expect(current.disabled).toBe(false);
  expect(passwordGroup.getByText(/Reset it on the machine Visor runs on/)).toBeTruthy();
  expect(
    passwordGroup.getByRole('button', { name: 'How to reset a forgotten password' }),
  ).toBeTruthy();
  expect(change).not.toHaveBeenCalled();
});

it('labels passkey and OIDC session sources accurately', () => {
  const { rerender } = renderComponent(
    <AuthenticationSettings
      metadata={{ passwordConfigured: true, localTrust: 'disabled', authSource: 'passkey' }}
    />,
  );

  expect(groupByLegend('Sign-in').getByText('Passkey')).toBeTruthy();

  rerender(
    <AuthenticationSettings
      metadata={{ passwordConfigured: true, localTrust: 'disabled', authSource: 'oidc' }}
    />,
  );

  expect(groupByLegend('Sign-in').getByText('Single sign-on')).toBeTruthy();
});

it('allows a password session to turn off device sign-in without bypassing confirmation', () => {
  renderComponent(
    <AuthenticationSettings
      metadata={{ ...local, passwordConfigured: true, authSource: 'password' }}
      onRevokeLocalTrust={async () => {}}
    />,
  );

  const passwordGroup = groupByLegend('Change password');

  expect(passwordGroup.getByText('Password changes are unavailable.')).toBeTruthy();
  expect(passwordGroup.getByLabelText<HTMLInputElement>('Current password').disabled).toBe(true);

  const deviceGroup = groupByLegend('Device sign-in');

  expect(deviceGroup.getByRole<HTMLInputElement>('checkbox').disabled).toBe(false);
  expect(
    deviceGroup.getByRole<HTMLButtonElement>('button', { name: 'Turn off device sign-in' })
      .disabled,
  ).toBe(true);
});

it('reports a missing session source and disabled device sign-in without inventing a local-app session', () => {
  renderComponent(
    <AuthenticationSettings
      metadata={{ passwordConfigured: true, localTrust: 'disabled', authSource: null }}
      onRevokeLocalTrust={async () => {}}
    />,
  );

  const signIn = groupByLegend('Sign-in');

  expect(signIn.queryByText('Signed in with')).toBeNull();
  expect(signIn.getByText('Off')).toBeTruthy();
  expect(signIn.queryByText('On for this app')).toBeNull();
  expect(screen.queryByRole('group', { name: 'Device sign-in' })).toBeNull();
  expect(
    groupByLegend('Change password').getByLabelText<HTMLInputElement>('Current password').disabled,
  ).toBe(true);
});

it('keeps additional sign-in methods open and preserves 2FA backup codes after clearing ?oidc=linked and refreshing metadata', async () => {
  const initialMetadata: AuthenticationMetadata = {
    passwordConfigured: true,
    localTrust: 'disabled',
    authSource: 'password',
    twoFactorEnabled: false,
    passkeysAvailable: false,
    oidc: {
      configured: true,
      enabled: false,
      linked: true,
      preset: 'google',
      displayName: 'Google',
      issuerUrl: 'https://accounts.google.com',
      clientId: 'google-client-id',
      hasClientSecret: true,
      scopes: ['openid', 'profile', 'email'],
      boundEmail: 'owner@example.com',
      boundSubject: 'sub-1',
      boundAt: 1_700_000_000_000,
    },
  };

  let twoFactorEnabled = false;
  let clearedCount = 0;

  const Harness = () => {
    const [oidcReturn, setOidcReturn] = useState<OidcReturnState | undefined>('linked');

    return (
      <AuthenticationSettings
        metadata={initialMetadata}
        oidcReturn={oidcReturn}
        onClearOidcReturn={() => {
          clearedCount += 1;
          setOidcReturn(undefined);
        }}
        onRefreshMetadata={async () => ({ ...initialMetadata, twoFactorEnabled })}
      />
    );
  };

  const { user } = renderComponent(<Harness />, {
    handleRequest: async (request) => {
      const path = new URL(request.url).pathname;

      if (path === '/api/auth/passkey/list') return Response.json({ passkeys: [] });

      if (path === '/api/auth/two-factor/setup') {
        return Response.json({
          totpURI: 'otpauth://totp/Visor:owner?secret=JBSWY3DPEHPK3PXP',
          qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
          backupCodes: ['SAVE-ME-1111', 'SAVE-ME-2222'],
        });
      }

      if (path === '/api/auth/two-factor/verify-totp') {
        twoFactorEnabled = true;

        return Response.json({
          authenticated: true,
          requiresAuth: true,
          owner: { id: 'owner-1', username: 'owner', name: 'Owner' },
        });
      }
    },
  });

  expect(await screen.findByText('Single sign-on account linked.')).toBeTruthy();
  await waitFor(() => {
    expect(clearedCount).toBe(1);
  });

  expect(screen.queryByRole('button', { name: 'Add passkey' })).toBeNull();

  const twoFactorSection = screen
    .getByRole('heading', { name: /two-factor authentication/i })
    .closest('section')!;

  const twoFactor = within(twoFactorSection);

  await user.click(twoFactor.getByRole('button', { name: 'Set up two-factor authentication' }));
  await user.type(twoFactor.getByLabelText('Current password'), 'my-current-password');
  await user.click(twoFactor.getByRole('button', { name: 'Continue' }));
  await user.type(await twoFactor.findByLabelText('Confirmation code'), '123456');
  await user.click(twoFactor.getByRole('button', { name: 'Verify and enable' }));

  expect(await twoFactor.findByText('SAVE-ME-1111')).toBeTruthy();
  expect(twoFactor.getByText('SAVE-ME-2222')).toBeTruthy();
});
