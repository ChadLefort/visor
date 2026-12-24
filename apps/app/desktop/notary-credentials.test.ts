import { expect, test } from 'bun:test';

import { notaryCredentials, withoutNotaryCredentials } from './notary-credentials';

test('build tools get the environment without the Apple sign-in', () => {
  const apple = { APPLE_ID: 'owner', APPLE_APP_PASSWORD: 'app-password', APPLE_TEAM_ID: 'TEAM' };

  expect(withoutNotaryCredentials({ ...apple, PATH: '/usr/bin' })).toEqual({ PATH: '/usr/bin' });
});

test('notaryCredentials prefers explicit profile, then env profile, then Apple ID credentials', () => {
  expect(notaryCredentials('visor-notary', {})).toEqual(['--keychain-profile', 'visor-notary']);
  expect(notaryCredentials(undefined, { APPLE_NOTARY_PROFILE: 'env-profile' })).toEqual([
    '--keychain-profile',
    'env-profile',
  ]);
  expect(
    notaryCredentials(undefined, {
      APPLE_ID: 'owner@example.com',
      APPLE_APP_PASSWORD: 'app-password',
      APPLE_TEAM_ID: 'TEAM123456',
    }),
  ).toEqual([
    '--apple-id',
    'owner@example.com',
    '--password',
    'app-password',
    '--team-id',
    'TEAM123456',
  ]);
  expect(() => notaryCredentials(undefined, {})).toThrow('Notarizing needs');
});
