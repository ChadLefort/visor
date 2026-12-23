import { afterEach, test } from 'bun:test';

import { apiPath } from '@visor/shared/api/api-paths';
import type { Ticket } from '@visor/shared/chats/ticket';
import { ticketPath } from '@visor/shared/chats/ticket-path';
import type { ErrorCode } from '@visor/shared/responses';
import { inVm } from '@visor/shared/vms/in-vm';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const VM = '/work/shop';

const inShop = {
  ...chatTicket,
  key: 'chat-shop',
  summary: 'Steady the turret',
  vm: VM,
  workspace: inVm(VM),
};

const EVENTS = `${ticketPath(inShop.key)}/events`;
const START = apiPath('startAgain', { key: inShop.key });

type Listed = Partial<Pick<Ticket, 'vmState' | 'starting'>>;

const listing = (state: Listed) =>
  dashboardFixture({ chats: [chatTicket, { ...inShop, ...state }] });

const openShop = async (state: Listed, refusal: string, code?: ErrorCode) => {
  chat = await openChat(conversationFixture(), {}, listing(state));

  const { sees, gone, press, searchFor, enter, refusePath, show } = chat;

  refusePath(EVENTS, refusal, code);
  show(conversationFixture({ ticket: inShop }));
  await sees('Reply to Visor');
  await press('p', { ctrl: true });
  await sees('Switch chats');
  await searchFor('Steady the turret');
  await gone('Archived chats');
  await enter();

  return chat;
};

const STOPPED = 'This chat’s VM is stopped.';

test('starts the stopped VM of a chat, and opens the chat once it answers', async () => {
  const { sees, enter, posted, allowPath } = await openShop(
    { vmState: 'stopped' },
    STOPPED,
    'vm-stopped',
  );

  await sees(STOPPED);
  await sees('enter Start the VM');

  allowPath(EVENTS);
  await enter();
  await posted(START);
  await sees('Reply to Visor');
});

test('shows the message and the VM being made for a chat that is starting, then the chat', async () => {
  const starting = { message: 'Steady it before Friday' };

  const { sees, allowPath, showDashboard } = await openShop(
    { vmState: 'packages', starting },
    'This chat starts once its VM is ready.',
  );

  await sees('Steady it before Friday');
  await sees('Installing the project’s packages in the VM.');

  allowPath(EVENTS);
  showDashboard(listing({}));
  await sees('Reply to Visor');
});

test('says why a chat could not start in its VM, and tries again', async () => {
  const starting = { message: 'Steady it before Friday', error: 'devvm is out of space.' };
  const { sees, enter, posted } = await openShop({ starting }, starting.error);

  await sees('Steady it before Friday');
  await sees('devvm is out of space.');
  await sees('enter Try again');
  await enter();
  await posted(START);
});
