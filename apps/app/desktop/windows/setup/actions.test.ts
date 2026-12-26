import { expect, test } from 'bun:test';

import { readSetupMessage } from './actions';

const token = 'this window';
const offers = (action: string) => ['install-wsl', 'make-user'].includes(action);
const read = (detail: unknown) => readSetupMessage(detail, { token, offers });

test('the page is heard only with its token, and only for what its screen offers', () => {
  expect(read({ token, action: 'install-wsl' })).toEqual({ action: 'install-wsl' });
  expect(read({ token, action: 'ready' })).toEqual({ action: 'ready' });
  expect(read({ token: 'another', action: 'install-wsl' })).toBeUndefined();
  expect(read({ action: 'install-wsl' })).toBeUndefined();
  expect(read({ token, action: 'restart-now' })).toBeUndefined();
  expect(read({ token, action: 'format-disk' })).toBeUndefined();
  expect(read({ token, action: 'make-user', name: 'sam' })).toBeUndefined();
  expect(read('install-wsl')).toBeUndefined();
});
