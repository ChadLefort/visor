import type { Page } from '@playwright/test';
import { AUTH_ENDPOINTS } from '@visor/shared/auth/auth';
import type { Session } from '@visor/shared/auth/auth';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

import { settingsPath } from '~/web/settings/paths';

const SIGNED_IN: Session = {
  authenticated: true,
  requiresAuth: true,
  owner: { id: 'fixture-owner', username: 'fixture.owner', name: 'Fixture Owner' },
};

const openSignedOut = async (page: Page, openFixture: OpenFixture, search = '') => {
  let session: Session = { authenticated: false, requiresAuth: true, owner: null };

  await fakeBackend(page, (request) => {
    switch (new URL(request.url).pathname) {
      case AUTH_ENDPOINTS.localLaunch:
      case AUTH_ENDPOINTS.signIn:
        session = SIGNED_IN;

        return Response.json(session);

      case AUTH_ENDPOINTS.session:
        return Response.json(session);

      case AUTH_ENDPOINTS.authMethods:
        return Response.json({ password: true, passkey: false, oidc: null });

      case settingsPath:
        return session.authenticated
          ? Response.json({ revision: 7 })
          : Response.json({ error: 'Sign in to control agents.' }, { status: 401 });

      default:
    }
  });
  await openFixture(new URL('./AuthGate.fixture.tsx', import.meta.url), { search });
};

test('the password opens the app at once, though the page asked for its settings before', async ({
  page,
  openFixture,
}) => {
  await openSignedOut(page, openFixture);
  await page.getByLabel('Username').fill('fixture.owner');
  await page.getByLabel('Password', { exact: true }).fill('a long enough passphrase');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('heading', { name: 'Revision 7' })).toBeVisible();
});

test("the desktop app's own sign-in opens the app without the form", async ({
  page,
  openFixture,
}) => {
  await openSignedOut(page, openFixture, '?launch');

  await expect(page.getByRole('heading', { name: 'Revision 7' })).toBeVisible();
});
