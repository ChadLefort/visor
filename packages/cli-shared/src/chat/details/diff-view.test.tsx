import { afterEach, expect, test } from 'bun:test';

import { GIT_ROUTES } from '@visor/shared/git/git';
import fixtures from '@visor/shared/git/git.fixtures.json';

import { gitChat } from '../git/git-chat.fixture';

const { open, close } = gitChat();

afterEach(close);

test('a file that has no changes any more says so, rather than showing another', async () => {
  const { click, sees, frame } = await open({
    '/api/tickets/chat-1/diff': { ...fixtures.compare.answer, patch: '' },
    [GIT_ROUTES.file.path]: fixtures.file,
  });

  await click('banner.ts');
  await sees('src/banner.ts has no changes any more.');
  expect(await frame()).not.toContain('Welcome');
});
