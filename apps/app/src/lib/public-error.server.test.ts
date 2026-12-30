import { expect, test } from 'bun:test';

import { RequestError } from '@visor/shared/responses';

import { parseSettingsUpdate } from '~/server/settings/repository';
import { parseSettings } from '~/server/settings/settings';
import { ManagedError } from '~/server/workspaces/managed-cli';

import { publicFailure } from './public-error.server';

const thrown = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return error;
  }

  throw new Error('Expected a failure');
};

test('settings validation and revision errors keep their public status and message', () => {
  expect(publicFailure(thrown(() => parseSettingsUpdate({})))).toEqual({
    status: 400,
    code: 'invalid-request',
    error: 'Provide settings and their current revision.',
  });
  expect(publicFailure(thrown(() => parseSettings({ unknown: true })))).toEqual({
    status: 400,
    code: 'invalid-request',
    error: 'Unknown application setting. Secrets and storage paths are not settings.',
  });
  expect(
    publicFailure(new RequestError('settings-conflict', 'Settings changed. Reload before saving.')),
  ).toEqual({
    status: 400,
    code: 'settings-conflict',
    error: 'Settings changed. Reload before saving.',
  });
});

test('missing tickets, control failures and managed failures keep their public statuses', () => {
  for (const [code, status] of [
    ['not-found', 404],
    ['invalid-request', 400],
    ['stale', 409],
    ['unavailable', 503],
  ] as const) {
    expect(publicFailure(new RequestError(code, 'Owner can act on this'))).toEqual({
      status,
      code,
      error: 'Owner can act on this',
    });
  }

  expect(publicFailure(new ManagedError('Start failed'))).toEqual({
    status: 409,
    code: 'managed-conflict',
    error: 'Start failed',
  });
});

test('unclassified failures keep the same minimal public envelope', () => {
  for (const error of [
    undefined,
    'fixture-secret',
    { code: 'stale', message: 'private' },
    new Error('private details'),
    new Error('Settings changed. Reload before saving.'),
  ]) {
    expect(publicFailure(error)).toEqual({
      status: 500,
      error: 'The request could not be completed. Check the local service and try again.',
    });
  }
});
