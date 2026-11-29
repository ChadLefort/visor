import { expect, test } from 'bun:test';

import { environmentNotice, noteLaunchEnvironment } from './environment-notice';

test('the backend keeps what a launch noticed about the shell, for Settings', () => {
  noteLaunchEnvironment({ from: 'last launch' });
  expect(environmentNotice()).toBeUndefined();

  noteLaunchEnvironment({ from: 'login shell', shell: 'timed out' });
  expect(environmentNotice()).toBeUndefined();

  noteLaunchEnvironment({ from: 'last launch', shell: 'timed out' });
  expect(environmentNotice()).toEqual({ unread: 'timed out' });

  const changes = { added: ['NEW_TOKEN'], removed: [], changed: ['PATH'] };

  noteLaunchEnvironment({ from: 'last launch', changes });
  expect(environmentNotice()).toEqual({ changes });
});
