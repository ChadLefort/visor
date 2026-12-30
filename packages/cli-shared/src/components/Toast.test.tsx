import { expect, test } from 'bun:test';

import { act } from 'react';

import { openConversation } from '../chat/app/chat-driver.fixture';
import { toast } from './Toast';

test('an error stays readable when something newer comes up', async () => {
  const { sees, frame } = await openConversation();

  await act(async () => {
    toast('Visor could not push the branch. '.repeat(6).trim(), 'error');
    toast('Merging #12...', 'info');
    toast('Merged #12');
  });

  await sees('Merged #12');
  expect(await frame()).toContain('Visor could not push the branch.');
  expect(await frame()).not.toContain('Merging #12...');
});
