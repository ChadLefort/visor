import { expect, test } from 'bun:test';

import { environmentNotice, noteLaunchEnvironment } from './environment-notice';

// Settings, Background shows it beside the restart, for as long as this backend runs.
test('the backend keeps what a launch noticed about the shell, for Settings', () => {
  noteLaunchEnvironment({ from: 'last launch' });
  expect(environmentNotice()).toBeUndefined();

  // A backend that read the shell itself after the launch's read failed has nothing to fix.
  noteLaunchEnvironment({ from: 'login shell', shell: 'timed out' });
  expect(environmentNotice()).toBeUndefined();

  noteLaunchEnvironment({ from: 'last launch', shell: 'timed out' });
  expect(environmentNotice()).toEqual({ unread: 'timed out' });

  const changes = { added: ['NEW_TOKEN'], removed: [], changed: ['PATH'] };

  noteLaunchEnvironment({ from: 'last launch', changes });
  expect(environmentNotice()).toEqual({ changes });
});
