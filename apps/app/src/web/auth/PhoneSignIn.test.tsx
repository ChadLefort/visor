/** @vitest-environment happy-dom */
import { expect, it, mock, spyOn } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';

import { PhoneSignIn } from './PhoneSignIn';

const ASSERTION = { id: 'credential', type: 'public-key' };
const CHALLENGE = 'c'.repeat(43);
const CALLBACK = 'https://visor.chadlefort.com/app/sso?claim=minted';

const webAuthn = await import('@simplewebauthn/browser');

await mock.module('@simplewebauthn/browser', () => ({
  ...webAuthn,
  startAuthentication: async () => ASSERTION,
}));

it('says the link is broken, and offers no passkey, when the app sent no challenge', () => {
  renderComponent(<PhoneSignIn />);

  expect(
    screen.getByText("This sign-in link isn't valid. Start again in the Visor app."),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Sign in with passkey' })).toBeNull();
});

it("sends the passkey with the app's challenge and hands the claim to the app's link", async () => {
  const assign = spyOn(window.location, 'assign').mockImplementation(() => {});
  let verified: unknown;

  const { user } = renderComponent(<PhoneSignIn codeChallenge={CHALLENGE} />, {
    handleRequest: async (request) => {
      const path = new URL(request.url).pathname;

      if (path === '/api/auth/passkey/authenticate/options') {
        return Response.json({ challenge: 'server-challenge', allowCredentials: [] });
      }

      if (path === '/api/auth/passkey/mobile/verify') {
        verified = await request.json();

        return Response.json({ url: CALLBACK });
      }
    },
  });

  await user.click(screen.getByRole('button', { name: 'Sign in with passkey' }));

  await waitFor(() => expect(assign).toHaveBeenCalledWith(CALLBACK));
  expect(verified).toMatchObject({ response: ASSERTION, codeChallenge: CHALLENGE });

  assign.mockRestore();
});

const LOOPBACK = 'http://127.0.0.1:54321/app/sso';

it('names the port of the program asking, and asks the owner before single sign-on starts', async () => {
  const assign = spyOn(window.location, 'assign').mockImplementation(() => {});
  const provider = 'https://idp.example/authorize?state=s';
  let approved: unknown;

  const { user } = renderComponent(
    <PhoneSignIn codeChallenge={CHALLENGE} callback={LOOPBACK} method="oidc" />,
    {
      handleRequest: async (request) => {
        if (new URL(request.url).pathname === '/api/auth/oidc/mobile/approve') {
          approved = await request.json();

          return Response.json({ url: provider });
        }
      },
    },
  );

  expect(screen.getByText(/listening on port 54321 asked for this/)).toBeTruthy();
  expect(approved).toBeUndefined();

  await user.click(screen.getByRole('button', { name: 'Continue with single sign-on' }));

  await waitFor(() => expect(assign).toHaveBeenCalledWith(provider));
  expect(approved).toEqual({ codeChallenge: CHALLENGE, callback: LOOPBACK });

  assign.mockRestore();
});

it('offers no single sign-on without a loopback callback to approve', () => {
  renderComponent(<PhoneSignIn codeChallenge={CHALLENGE} method="oidc" />);

  expect(
    screen.getByText("This sign-in link isn't valid. Start again in the Visor app."),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Continue with single sign-on' })).toBeNull();
});
