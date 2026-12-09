import { expect, test } from 'bun:test';

import { createBackground } from './background';

test('the backend keeps what a launch noticed about the shell, for Settings', async () => {
  const background = createBackground();

  background.noteLaunch({ from: 'last launch' });
  expect((await background.status()).environment).toBeUndefined();

  background.noteLaunch({ from: 'login shell', shell: 'timed out' });
  expect((await background.status()).environment).toBeUndefined();

  background.noteLaunch({ from: 'last launch', shell: 'timed out' });
  expect((await background.status()).environment).toEqual({ unread: 'timed out' });

  const changes = { added: ['NEW_TOKEN'], removed: [], changed: ['PATH'] };

  background.noteLaunch({ from: 'last launch', changes });
  expect((await background.status()).environment).toEqual({ changes });
});
