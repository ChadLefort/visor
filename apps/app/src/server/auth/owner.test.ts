import { expect, test } from 'bun:test';

import { WorkflowControlError } from '@visor/shared/responses';

import { ownerOf } from './owner';

test('missing owners keep the feature message and invalid-request error code', () => {
  try {
    ownerOf({}, 'Sign in to manage tasks.');
    throw new Error('Owner check did not reject.');
  } catch (error) {
    expect(error).toBeInstanceOf(WorkflowControlError);
    expect(error).toMatchObject({ code: 'invalid-request', message: 'Sign in to manage tasks.' });
  }
});
