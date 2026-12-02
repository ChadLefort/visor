/** @vitest-environment happy-dom */
import { expect, it, mock, spyOn } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';

import { PhonePasskey } from './PhonePasskey';

const ASSERTION = { id: 'credential', type: 'public-key' };
const CHALLENGE = 'c'.repeat(43);
const CALLBACK = 'https://visor.chadlefort.com/app/sso?claim=minted';

const webAuthn = await import('@simplewebauthn/browser');

await mock.module('@simplewebauthn/browser', () => ({
  ...webAuthn,
  startAuthentication: async () => ASSERTION,
}));

it('says the link is broken, and offers no passkey, when the app sent no challenge', () => {
  renderComponent(<PhonePasskey />);

  expect(
    screen.getByText("This sign-in link isn't valid. Start again in the Visor app."),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Sign in with passkey' })).toBeNull();
});

it("sends the passkey with the app's challenge and hands the claim to the app's link", async () => {
  const assign = spyOn(window.location, 'assign').mockImplementation(() => {});
  let verified: unknown;

  const { user } = renderComponent(<PhonePasskey codeChallenge={CHALLENGE} />, {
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
