import { expect, it, mock } from 'bun:test';

import type { AuthenticationMetadata } from '@visor/shared/auth';
import { renderToStaticMarkup } from 'react-dom/server';

import { AuthenticationSettings } from './AuthenticationSettings';

const local: AuthenticationMetadata = {
  passwordConfigured: false,
  localTrust: 'enabled',
  authSource: 'trusted-local',
};

const inputs = (html: string) => html.match(/<input[^>]*>/g) ?? [];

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
  expect(inputs(html).find((input) => input.includes('type="checkbox"'))).toMatch(/\bdisabled\b/);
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

  const confirmation = inputs(html).find((input) => input.includes('type="checkbox"'));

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
  expect(inputs(html).find((input) => input.includes('type="checkbox"'))).toBeUndefined();
  expect(html.match(/<button([^>]*)>Refresh<\/button>/)?.[1]).not.toMatch(/\bdisabled\b/);
  expect(refresh).not.toHaveBeenCalled();
  expect(setPassword).not.toHaveBeenCalled();
  expect(revoke).not.toHaveBeenCalled();
});

it('offers a current-password change independent of local device sign-in', () => {
  const change = mock(async (_current: string, _next: string) => {});

  const html = renderToStaticMarkup(
    <AuthenticationSettings
      metadata={{ passwordConfigured: true, localTrust: 'unavailable', authSource: 'password' }}
      onChangePassword={change}
    />,
  );

  expect(html).toContain('Configured');
  expect(html).toContain('Unavailable');
  expect(html).toContain('Current password');
  expect(html).toContain('Confirm new password');
  expect(html).toContain('owner:reset-password');
  expect(inputs(html)).toHaveLength(3);
  expect(inputs(html)[0]).toContain('autoComplete="current-password"');
  expect(inputs(html)[1]).toContain('autoComplete="new-password"');
  expect(inputs(html)[0]).not.toContain('data-bwignore');
  expect(inputs(html)[1]).not.toContain('data-bwignore');
  expect(inputs(html)[0]).not.toMatch(/\bdisabled\b/);
  expect(change).not.toHaveBeenCalled();
});

it('allows a password session to turn off device sign-in without bypassing confirmation', () => {
  const html = renderToStaticMarkup(
    <AuthenticationSettings
      metadata={{ ...local, passwordConfigured: true, authSource: 'password' }}
      onRevokeLocalTrust={async () => {}}
    />,
  );

  expect(html).toContain('Password changes are unavailable');
  expect(inputs(html).find((input) => input.includes('type="password"'))).toMatch(/\bdisabled\b/);
  expect(inputs(html).find((input) => input.includes('type="checkbox"'))).not.toMatch(
    /\bdisabled\b/,
  );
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

  expect(html).not.toContain('Signed in with');
  expect(html).toContain('Off');
  expect(html).not.toContain('On for this app');
  expect(html).not.toContain('Turn off device sign-in');
  expect(inputs(html)).toHaveLength(3);
  expect(inputs(html)[0]).toMatch(/\bdisabled\b/);
});
