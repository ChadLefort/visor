import { expect, it } from 'bun:test';

import type { NewChatInput } from '@visor/shared/chats/chats';
import { dashboard } from '@visor/shared/home/dashboard.fixture';

import { FIXTURE_OWNER } from '~/server/runtime/application.fixture';

import { gitDependencies } from './checkouts';

it('asks about a checkout here on this computer, also when its project uses a VM', async () => {
  const started: NewChatInput[] = [];

  const { ask } = gitDependencies(
    {
      code: { allowed: async () => true },
      conversations: { checkout: async () => undefined, message: async () => undefined },
      chats: {
        createChat: async (input) => {
          started.push(input);

          return { key: 'chat-1' };
        },
      },
      dashboardConversations: async () => dashboard,
      complete: async () => '',
    },
    '/passes',
    { find: async () => undefined } as never,
  );

  expect(await ask({ path: '/work/shop' }, 'Commit this', FIXTURE_OWNER)).toBe('chat-1');
  expect(started).toMatchObject([{ folder: '/work/shop', vm: null }]);
});
