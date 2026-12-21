import { expect, test } from 'bun:test';

import { notaryCredentials } from './notary-credentials';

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
