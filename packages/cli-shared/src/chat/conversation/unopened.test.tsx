import { afterEach, expect, test } from 'bun:test';

import { API_PATHS, apiPath } from '@visor/shared/api/api-paths';
import { ticketPath } from '@visor/shared/chats/ticket-path';
import { inVm } from '@visor/shared/vms/in-vm';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const VM = '/work/shop';
const START = apiPath('vmAction', { action: 'start' });

const inShop = {
  ...chatTicket,
  key: 'chat-shop',
  summary: 'Steady the turret',
  vm: VM,
  workspace: inVm(VM),
};

test('starts the stopped VM of a chat, and opens the chat once it answers', async () => {
  const doing: Record<string, string> = { [VM]: 'stopped' };

  chat = await openChat(
    conversationFixture(),
    {
      [API_PATHS.vmsDoing]: () => doing,
      [START]: {
        name: 'devvm-shop',
        folder: VM,
        running: true,
        clone: true,
        network: 'allowlist',
        image: 'base',
        desktop: false,
      },
    },
    dashboardFixture({ chats: [chatTicket, inShop] }),
  );

  const { sees, gone, press, searchFor, enter, posted, allowPath, refusePath, show } = chat;
  const events = `${ticketPath(inShop.key)}/events`;

  refusePath(events, 'This chat’s VM is stopped.');
  show(conversationFixture({ ticket: inShop }));
  await sees('Reply to Visor');
  await press('p', { ctrl: true });
  await sees('Switch chats');
  await searchFor('Steady the turret');
  await gone('Archived chats');
  await enter();
  await sees('This chat’s VM is stopped.');
  await sees('enter Start the VM');

  allowPath(events);
  delete doing[VM];
  await enter();
  expect(await posted(START)).toEqual({ folder: VM });
  await sees('Reply to Visor');
});
