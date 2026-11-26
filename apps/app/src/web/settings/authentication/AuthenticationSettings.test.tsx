/** @vitest-environment happy-dom */
import { expect, it, mock } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { AuthenticationMetadata } from '@visor/shared/auth';
import { renderComponent } from '@visor/testing/render.fixture';
import { useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { OidcReturnState } from '../routes';
import { AuthenticationSettings } from './AuthenticationSettings';

const local: AuthenticationMetadata = {
  passwordConfigured: false,
  localTrust: 'enabled',
  authSource: 'trusted-local',
};

const inputs = (html: string) => html.match(/<input[^>]*>/g) ?? [];

const section = (html: string, settingId: string) =>
  html.match(
    new RegExp(`<fieldset[^>]*data-setting-id="${settingId}"[\\s\\S]*?</fieldset>`),
  )?.[0] ?? '';

const confirmationCheckbox = (html: string) =>
  inputs(section(html, 'account.localTrust')).find((input) => input.includes('type="checkbox"'));

it('keeps account details collapsed and describes local-app availability without promising automatic web sign-in', () => {
  const html = renderToStaticMarkup(<AuthenticationSettings metadata={local} />);

  for (const text of [
    'Sign-in',
    'Not configured',
    'On for this app',
    'Local app',
    'Browsers still sign in with your password',
    'Password sessions and running tasks carry on',
    'No password is set',
  ])
    expect(html).toContain(text);

  expect(html).not.toMatch(/<details[^>]*\bopen=/);
});

it('keeps controls disconnected until real callbacks are supplied and uses a non-query new-password form', () => {
  const html = renderToStaticMarkup(<AuthenticationSettings metadata={local} />);
  const password = inputs(html).find((input) => input.includes('type="password"'));

  expect(password).toMatch(/\bdisabled\b/);
  expect(password).toContain('autoComplete="new-password"');
  expect(password).toMatch(/minLength="12"/i);
  expect(password).toMatch(/maxLength="128"/i);
  expect(password).not.toMatch(/\bname=/);
  expect(html).toContain('method="post"');
  expect(confirmationCheckbox(html)).toMatch(/\bdisabled\b/);
  expect(html).toContain('Password setup is unavailable');
  expect(html).toContain('Device sign-in controls are unavailable');
  expect(html).not.toContain('Device sign-in turned off');
});

it('never calls metadata, password or revocation callbacks just by rendering and requires explicit sign-out confirmation', () => {
  const refresh = mock(async () => local);
  const setPassword = mock(async (_password: string) => {});
  const revoke = mock(async () => {});

  const html = renderToStaticMarkup(
    <AuthenticationSettings
      metadata={local}
      onRefreshMetadata={refresh}
      onSetPassword={setPassword}
      onRevokeLocalTrust={revoke}
    />,
  );

  expect(inputs(html).find((input) => input.includes('type="password"'))).not.toMatch(
    /\bdisabled\b/,
  );

  const confirmation = confirmationCheckbox(html);

  expect(confirmation).not.toMatch(/\bdisabled\b/);
  expect(confirmation).not.toMatch(/\bchecked\b/);
  expect(html.match(/<button([^>]*)>Turn off device sign-in<\/button>/)?.[1]).toMatch(
    /\bdisabled\b/,
  );
  expect(refresh).not.toHaveBeenCalled();
  expect(setPassword).not.toHaveBeenCalled();
  expect(revoke).not.toHaveBeenCalled();
});

it('treats missing metadata as unavailable and does not offer a revocation action against an unknown Mac state', () => {
  const refresh = mock(async () => local);
  const setPassword = mock(async (_password: string) => {});
  const revoke = mock(async () => {});

  const html = renderToStaticMarkup(
    <AuthenticationSettings
      onRefreshMetadata={refresh}
      onSetPassword={setPassword}
      onRevokeLocalTrust={revoke}
    />,
  );

  expect(html).toContain('Sign-in details are unavailable');
  expect(html).not.toContain('Not configured');
  expect(html).not.toContain('No password is set');
  expect(inputs(html).find((input) => input.includes('type="password"'))).toMatch(/\bdisabled\b/);
  expect(confirmationCheckbox(html)).toBeUndefined();
  expect(html.match(/<button([^>]*)>Refresh<\/button>/)?.[1]).not.toMatch(/\bdisabled\b/);
  expect(refresh).not.toHaveBeenCalled();
  expect(setPassword).not.toHaveBeenCalled();
  expect(revoke).not.toHaveBeenCalled();
});

it('offers a current-password change with both recovery commands independent of local device sign-in', () => {
  const change = mock(async (_current: string, _next: string) => {});

  const html = renderToStaticMarkup(
    <AuthenticationSettings
      metadata={{ passwordConfigured: true, localTrust: 'unavailable', authSource: 'password' }}
      onChangePassword={change}
    />,
  );

  const passwordInputs = inputs(section(html, 'account.password'));

  expect(html).toContain('Configured');
  expect(html).toContain('Unavailable');
  expect(html).toContain('Current password');
  expect(html).toContain('Confirm new password');
  expect(html).toContain('visor durable stop');
  expect(html).toContain('visor auth reset-password');
  expect(html).toContain('owner:reset-password');
  expect(html).not.toContain('visor auth recover');
  expect(passwordInputs).toHaveLength(3);
  expect(passwordInputs[0]).toContain('autoComplete="current-password"');
  expect(passwordInputs[1]).toContain('autoComplete="new-password"');
  expect(passwordInputs[0]).not.toContain('data-bwignore');
  expect(passwordInputs[1]).not.toContain('data-bwignore');
  expect(passwordInputs[0]).not.toMatch(/\bdisabled\b/);
  expect(change).not.toHaveBeenCalled();
});

it('labels passkey and OIDC session sources accurately', () => {
  const passkeyHtml = renderToStaticMarkup(
    <AuthenticationSettings
      metadata={{ passwordConfigured: true, localTrust: 'disabled', authSource: 'passkey' }}
    />,
  );

  expect(passkeyHtml).toContain('Passkey');

  const oidcHtml = renderToStaticMarkup(
    <AuthenticationSettings
      metadata={{ passwordConfigured: true, localTrust: 'disabled', authSource: 'oidc' }}
    />,
  );

  expect(oidcHtml).toContain('Single sign-on');
});

it('allows a password session to turn off device sign-in without bypassing confirmation', () => {
  const html = renderToStaticMarkup(
    <AuthenticationSettings
      metadata={{ ...local, passwordConfigured: true, authSource: 'password' }}
      onRevokeLocalTrust={async () => {}}
    />,
  );

  expect(html).toContain('Password changes are unavailable');
  expect(inputs(section(html, 'account.password'))[0]).toMatch(/\bdisabled\b/);
  expect(confirmationCheckbox(html)).not.toMatch(/\bdisabled\b/);
  expect(html.match(/<button([^>]*)>Turn off device sign-in<\/button>/)?.[1]).toMatch(
    /\bdisabled\b/,
  );
});

it('reports a missing session source and disabled device sign-in without inventing a local-app session', () => {
  const html = renderToStaticMarkup(
    <AuthenticationSettings
      metadata={{ passwordConfigured: true, localTrust: 'disabled', authSource: null }}
      onRevokeLocalTrust={async () => {}}
    />,
  );

  const passwordInputs = inputs(section(html, 'account.password'));

  expect(html).not.toContain('Signed in with');
  expect(html).toContain('Off');
  expect(html).not.toContain('On for this app');
  expect(html).not.toContain('Turn off device sign-in');
  expect(passwordInputs).toHaveLength(3);
  expect(passwordInputs[0]).toMatch(/\bdisabled\b/);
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

  // Returning with ?oidc=linked opens the disclosure, shows the linked notice, and clears the param.
  expect(await screen.findByText('Single sign-on account linked.')).toBeTruthy();
  await waitFor(() => {
    expect(clearedCount).toBe(1);
  });

  // IP-host passkeys unavailability surfaces guidance instead of an Add passkey form.
  expect(screen.getByText(/not an IP address like/i)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Add passkey' })).toBeNull();

  // Enabling 2FA refreshes metadata; the disclosure must stay open so backup codes stay visible.
  const twoFactor = within(
    document.querySelector<HTMLElement>('[data-setting-id="account.twoFactor"]')!,
  );

  await user.click(twoFactor.getByRole('button', { name: 'Set up two-factor authentication' }));
  await user.type(twoFactor.getByLabelText('Current password'), 'my-current-password');
  await user.click(twoFactor.getByRole('button', { name: 'Continue' }));
  await user.type(await twoFactor.findByLabelText('Confirmation code'), '123456');
  await user.click(twoFactor.getByRole('button', { name: 'Verify and enable' }));

  expect(await twoFactor.findByText('SAVE-ME-1111')).toBeTruthy();
  expect(twoFactor.getByText('SAVE-ME-2222')).toBeTruthy();
});
