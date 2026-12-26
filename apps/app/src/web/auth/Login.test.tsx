/** @vitest-environment happy-dom */
import { expect, it, mock } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import { renderComponent, restoreAfterTest } from '@visor/testing/render.fixture';

import { SESSION_KEY } from '~/web/data/query-keys';

import { Login } from './Login';

const SESSION = {
  authenticated: true,
  requiresAuth: true,
  owner: { id: 'owner-1', username: 'owner', name: 'Owner' },
};

it('names Visor once, in its typed name, and heads the form with Sign in', () => {
  renderComponent(<Login />);

  expect(screen.queryAllByRole('img')).toEqual([]);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Sign in');
  expect(screen.getAllByText('Visor')).toHaveLength(1);
});

it('says to set a password when there is none, and takes one set meanwhile', async () => {
  let password = false;

  const { user } = renderComponent(<Login />, {
    handleRequest: (request) =>
      new URL(request.url).pathname === '/api/auth/methods'
        ? Response.json({ password, passkey: false, oidc: null })
        : undefined,
  });

  await screen.findByRole('heading', { name: 'Set a password first' });
  expect(screen.queryByLabelText('Password')).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Check again' }));
  expect((await screen.findByRole('alert')).textContent).toContain("There's still no password.");

  password = true;
  await user.click(screen.getByRole('button', { name: 'Check again' }));
  await screen.findByLabelText('Password');
});

it('labels the credential fields for password managers, defaults Remember me on, and passes rememberMe', async () => {
  let signInBody: unknown;

  const { user, queryClient } = renderComponent(<Login />, {
    handleRequest: async (request) => {
      const path = new URL(request.url).pathname;

      if (path === '/api/auth/methods') {
        return Response.json({ password: true, passkey: false, oidc: null });
      }

      if (path === '/api/auth/sign-in') {
        signInBody = await request.json();

        return Response.json(SESSION);
      }
    },
  });

  const username = screen.getByLabelText<HTMLInputElement>('Username');
  const password = screen.getByLabelText<HTMLInputElement>('Password');

  const remember = screen.getByRole<HTMLInputElement>('checkbox', {
    name: /^keep me signed in$/i,
  });

  const submit = screen.getByRole('button', { name: 'Sign in' });

  expect(username).toMatchObject({
    required: true,
    autocomplete: 'username',
    minLength: 3,
    maxLength: 30,
  });
  expect(password).toMatchObject({
    required: true,
    type: 'password',
    autocomplete: 'current-password',
    maxLength: 128,
  });
  expect(remember.checked).toBe(true);
  expect(submit.hasAttribute('disabled')).toBe(true);

  await user.type(username, 'owner');
  expect(submit.hasAttribute('disabled')).toBe(true);
  await user.type(password, 'a long enough passphrase');
  expect(submit.hasAttribute('disabled')).toBe(false);

  await user.click(remember);
  expect(remember.checked).toBe(false);
  await user.click(submit);

  await waitFor(() => {
    expect(queryClient.getQueryData(SESSION_KEY)).toEqual(SESSION);
  });
  expect(signInBody).toEqual({
    username: 'owner',
    password: 'a long enough passphrase',
    rememberMe: false,
  });
});

it('transitions to two-factor verification, supports backup codes, and lets the user go back', async () => {
  let verifyPath = '';
  let verifyBody: unknown;

  const { user, queryClient } = renderComponent(<Login />, {
    handleRequest: async (request) => {
      const path = new URL(request.url).pathname;

      if (path === '/api/auth/methods') {
        return Response.json({ password: true, passkey: false, oidc: null });
      }

      if (path === '/api/auth/sign-in') {
        return Response.json({
          twoFactorRedirect: true,
          twoFactorMethods: ['totp', 'backup-code'],
        });
      }

      if (path === '/api/auth/two-factor/verify-backup-code') {
        verifyPath = path;
        verifyBody = await request.json();

        return Response.json(SESSION);
      }
    },
  });

  await user.type(screen.getByLabelText('Username'), 'owner');
  await user.type(screen.getByLabelText('Password'), 'a long enough passphrase');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));

  expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(
    'Two-factor verification',
  );

  const totpInput = screen.getByLabelText<HTMLInputElement>('Authenticator code');

  expect(totpInput.autocomplete).toBe('one-time-code');
  expect(totpInput.inputMode).toBe('numeric');
  expect(totpInput.hasAttribute('data-1p-ignore')).toBe(false);
  expect(totpInput.hasAttribute('data-bwignore')).toBe(false);

  await user.click(screen.getByRole('button', { name: 'Back to sign in' }));
  expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Sign in');

  await user.type(screen.getByLabelText('Password'), 'a long enough passphrase');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  await screen.findByRole('heading', { level: 1, name: 'Two-factor verification' });

  await user.click(screen.getByRole('button', { name: 'Use a backup code' }));

  const backupInput = screen.getByLabelText<HTMLInputElement>('Backup code');

  const trustBox = screen.getByRole<HTMLInputElement>('checkbox', {
    name: /trust this browser for 30 days/i,
  });

  expect(trustBox.checked).toBe(true);
  await user.type(backupInput, 'RECOVERY-1234');
  await user.click(screen.getByRole('button', { name: 'Verify' }));

  await waitFor(() => {
    expect(queryClient.getQueryData(SESSION_KEY)).toEqual(SESSION);
  });

  expect(verifyPath).toBe('/api/auth/two-factor/verify-backup-code');
  expect(verifyBody).toEqual({ code: 'RECOVERY-1234', trustDevice: true });
});

it('shows branded OIDC and passkey buttons alongside the password fallback and runs passkey verification', async () => {
  const originalPublicKey = globalThis.PublicKeyCredential;
  const originalCredentials = navigator.credentials;

  Object.defineProperty(globalThis, 'PublicKeyCredential', {
    configurable: true,
    value: class FakePublicKeyCredential {},
  });

  const getCredential = mock(async () => ({
    id: 'cred-1',
    rawId: new Uint8Array([1, 2, 3]).buffer,
    type: 'public-key',
    authenticatorAttachment: 'platform',
    getClientExtensionResults: () => ({}),
    response: {
      clientDataJSON: new Uint8Array([4, 5]).buffer,
      authenticatorData: new Uint8Array([6, 7]).buffer,
      signature: new Uint8Array([8, 9]).buffer,
      userHandle: new Uint8Array([10]).buffer,
    },
  }));

  Object.defineProperty(navigator, 'credentials', {
    configurable: true,
    value: { get: getCredential },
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

  let verifyBody: unknown;

  const { user, queryClient } = renderComponent(<Login />, {
    handleRequest: async (request) => {
      const path = new URL(request.url).pathname;

      if (path === '/api/auth/methods') {
        return Response.json({
          password: true,
          passkey: true,
          oidc: {
            preset: 'authentik',
            displayName: 'Authentik',
            color: '#fd4b2d',
            ink: '#ffffff',
          },
        });
      }

      if (path === '/api/auth/passkey/authenticate/options') {
        return Response.json({ challenge: 'AQID', rpId: 'localhost' });
      }

      if (path === '/api/auth/passkey/authenticate/verify') {
        verifyBody = await request.json();

        return Response.json(SESSION);
      }
    },
  });

  await waitFor(() => {
    const button = screen.getByRole('button', { name: 'Sign in with Authentik' });

    expect(button.hasAttribute('disabled')).toBe(false);
  });

  const passkeyButton = screen.getByRole('button', { name: 'Sign in with passkey' });

  expect(screen.getByLabelText('Username')).toBeTruthy();
  expect(screen.getByLabelText('Password')).toBeTruthy();
  expect(screen.queryAllByRole('img')).toEqual([]);

  await user.click(passkeyButton);

  await waitFor(() => {
    expect(queryClient.getQueryData(SESSION_KEY)).toEqual(SESSION);
  });

  expect(getCredential).toHaveBeenCalledTimes(1);
  expect(verifyBody).toMatchObject({
    rememberMe: true,
    response: { id: 'cred-1', type: 'public-key' },
  });
});
