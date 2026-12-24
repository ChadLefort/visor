/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { AuthenticationMetadata, Session } from '@visor/shared/auth/auth';
import { restoreAfterTest } from '@visor/testing/render.fixture';

import { preferences } from '~/web/preferences/store';

import { settingsFixture } from './fixtures.test-utils';
import { renderSettings } from './settings-page.fixture';

const owner: Session = {
  authenticated: true,
  requiresAuth: true,
  owner: { id: 'fixture-owner-id', username: 'fixture-owner', name: 'Fixture Owner' },
};

type Server = {
  revoke?: 'signs out' | 'fails after turning off';
  passwordConfigured?: boolean;
};

const CURRENT = 'fixture-current-password';

const accountServer = ({ revoke, passwordConfigured = false }: Server = {}) => {
  let session = owner;

  let metadata: AuthenticationMetadata = {
    passwordConfigured,
    localTrust: 'enabled',
    authSource: 'trusted-local',
  };

  return async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/session') return Response.json(session);

    if (pathname === '/api/auth/metadata') return Response.json(metadata);

    if (pathname === '/api/settings') return Response.json(settingsFixture);

    if (pathname === '/api/auth/password') {
      metadata = { ...metadata, passwordConfigured: true };

      return Response.json({ ok: true });
    }

    if (pathname === '/api/auth/password/change') {
      const body = (await request.json()) as { currentPassword?: string; newPassword?: string };

      return body.currentPassword === CURRENT && typeof body.newPassword === 'string'
        ? Response.json({ ok: true })
        : Response.json({ error: 'Current password is incorrect.' }, { status: 401 });
    }

    if (pathname === '/api/push') return Response.json({ publicKey: 'AQID', devices: [] });

    if (pathname === '/api/auth/local-trust/revoke') {
      metadata = { ...metadata, localTrust: 'disabled' };

      if (revoke === 'signs out') session = { ...owner, authenticated: false, owner: null };

      return revoke === 'fails after turning off'
        ? Response.json({ error: 'Lost the reply' }, { status: 500 })
        : Response.json({ ok: true });
    }

    if (pathname.startsWith('/api/')) return Response.json({ error: 'Not here' }, { status: 404 });

    return undefined;
  };
};

const signInDetail = (term: string) =>
  waitFor(() => {
    const found = [...document.querySelectorAll('.authentication-metadata dt')].find(
      (each) => each.textContent === term,
    );

    const value = found?.nextElementSibling?.textContent;

    if (!value) throw new Error(`No sign-in detail reads ${term}.`);

    return value;
  });

const turnOffDeviceSignIn = async (page: Awaited<ReturnType<typeof renderSettings>>) => {
  await page.user.click(
    await screen.findByRole('checkbox', {
      name: 'I understand local app sessions will be signed out.',
    }),
  );
  await page.user.click(screen.getByRole('button', { name: 'Turn off device sign-in' }));
};

it('setting the first password reads the sign-in details again, which now have one', async () => {
  const page = await renderSettings('/settings/account', accountServer());

  expect(await signInDetail('Password')).toBe('Not configured');

  const form = screen.getByRole('group', { name: 'Password' });

  await page.user.type(
    within(form).getByLabelText(/^New password/),
    'fixture-password-long-enough',
  );
  await page.user.click(within(form).getByRole('button', { name: 'Set password' }));

  await waitFor(async () => expect(await signInDetail('Password')).toBe('Configured'));
});

it('turning off device sign-in reads the session again, so a device it signed out sees Sign in', async () => {
  const page = await renderSettings('/settings/account', accountServer({ revoke: 'signs out' }));

  expect(await signInDetail('Device sign-in')).toBe('On for this app');
  await turnOffDeviceSignIn(page);

  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy();
});

it('a turn-off the server never confirmed still shows what it did, beside the failure', async () => {
  const page = await renderSettings(
    '/settings/account',
    accountServer({ revoke: 'fails after turning off' }),
  );

  expect(await signInDetail('Device sign-in')).toBe('On for this app');
  await turnOffDeviceSignIn(page);

  expect((await screen.findByRole('alert')).textContent).toBe(
    'The change could not be confirmed. Refresh sign-in details before trying again.',
  );
  await waitFor(async () => expect(await signInDetail('Device sign-in')).toBe('Off'));
});

// The server forgets every device as the password changes, so this browser has to sign up again.
const allowPush = () => {
  const subscription = {
    options: { applicationServerKey: new Uint8Array([1, 2, 3]).buffer },
    toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/this-browser' }),
  };

  const stub = (target: object, name: string, value: unknown) => {
    const before = Object.getOwnPropertyDescriptor(target, name);

    Object.defineProperty(target, name, { configurable: true, value });
    restoreAfterTest(() => {
      if (before) Object.defineProperty(target, name, before);
      else Reflect.deleteProperty(target, name);
    });
  };

  stub(window, 'visorDesktop', undefined);
  stub(window, 'isSecureContext', true);
  stub(window, 'PushManager', class {});
  stub(globalThis, 'Notification', { permission: 'granted' });
  stub(navigator, 'serviceWorker', {
    ready: Promise.resolve({ pushManager: { getSubscription: async () => subscription } }),
  });
  preferences.setState({ notifications: true });
};

it('changing the password signs out the others and keeps notifications in this browser', async () => {
  const answer = accountServer({ passwordConfigured: true });
  const sent: string[] = [];

  const page = await renderSettings('/settings/account', (request) => {
    sent.push(new URL(request.url).pathname);

    return answer(request);
  });

  expect(await signInDetail('Password')).toBe('Configured');

  const form = screen.getByRole('group', { name: 'Change password' });
  const next = 'fixture-new-password-long-enough';

  allowPush();
  await page.user.type(within(form).getByLabelText(/^Current password/), CURRENT);
  await page.user.type(within(form).getByLabelText(/^New password/), next);
  await page.user.type(within(form).getByLabelText(/^Confirm new password/), next);
  await page.user.click(within(form).getByRole('button', { name: 'Change password' }));

  expect(
    await screen.findByText('Password changed. Other signed-in sessions were signed out.'),
  ).toBeTruthy();
  await waitFor(() => expect(sent).toContain('/api/push/subscribe'));
});
