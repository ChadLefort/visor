import { afterEach, expect, test } from 'bun:test';

import type { Dashboard } from '@visor/shared/home/dashboard';
import { itemNeed } from '@visor/shared/needs-you/listed-needs';
import type { Need } from '@visor/shared/needs-you/listed-needs';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import { needDismissal } from '@visor/shared/needs-you/needs-you-dismissals';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';
import { dueTodo, linkedChat, mergeNeed, needsFixture, TOWER } from './needs.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const TODO_ID = 'todo-11111111-1111-4111-8111-111111111111';

const asking = { ...chatTicket, key: 'chat-2', summary: 'Sort it', question: 'By name?' };

const need = (item: NeedsYouItem): Need => ({ kind: 'need', id: item.id, need: item });

const DASHBOARD: Partial<Dashboard> = {
  chats: [chatTicket, asking],
  todos: [
    {
      id: TODO_ID,
      title: 'Send the invoice',
      notes: 'With the VAT number.',
      revision: 1,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
  ],
};

const open = async (needs: readonly Need[], answers?: Record<string, unknown>) => {
  chat = await openChat(conversationFixture(), answers, dashboardFixture(DASHBOARD));
  await chat.sees('1 needs you');
  chat.showNeeds(needsFixture(needs));

  return chat;
};

const ALL = [need(mergeNeed(12)), itemNeed(asking), itemNeed(linkedChat), need(dueTodo)];

test('lists every kind in the order Visor sends, and counts them in the title', async () => {
  const { press, sees, rowOf } = await open(ALL);

  await sees('4 need you');
  await press('e', { ctrl: true });
  await sees('Merge PR Change 12');
  await sees('By name?');
  await sees('Tower · Which folder?');

  const rows = [
    await rowOf('Merge PR Change 12'),
    await rowOf('Sort it'),
    await rowOf('Run the audit'),
    await rowOf('Due today Send the invoice'),
  ];

  expect(rows).toEqual(rows.toSorted((a, b) => a - b));
});

test('opens a pull request and a todo here, and a linked chat on its instance', async () => {
  const { press, sees, click, opened, posted } = await open(ALL, {
    '/api/link/sign-in': { url: `${TOWER.url}/signed-in` },
  });

  await press('e', { ctrl: true });
  await click('Merge PR Change 12');
  await sees('Screen of work/shop#12');
  await press('ESCAPE');
  await click('Run the audit');
  expect(await posted('/api/link/sign-in')).toEqual({ url: TOWER.url, next: '/chat/chat-9' });
  await opened('/signed-in');
  await click('Due today Send the invoice');
  await sees('With the VAT number.');
});

test('dismisses a row, and brings it back from the pop-up', async () => {
  const { press, enter, sees, gone, posted, postedAll, showDashboard, rightClick } =
    await open(ALL);

  await press('e', { ctrl: true });
  await rightClick('Merge PR Change 12');
  await sees("Don't suggest this");
  await press('d');

  const dismissal = needDismissal(mergeNeed(12), 'dismiss', { now: Date.now(), timeZone: 'UTC' });

  expect(await posted('/api/needs/dismissals')).toEqual({ add: [dismissal] });

  showDashboard(
    dashboardFixture({
      ...DASHBOARD,
      needDismissals: [{ ...dismissal, at: new Date().toISOString() }],
    }),
  );
  await sees('3 need you');
  await gone('Merge PR Change 12');
  await press(' ');
  await press('y');
  await sees('Dismissed until it changes');

  for (let row = 0; row < 3; row += 1) await press('ARROW_DOWN');

  await enter();
  expect((await postedAll('/api/needs/dismissals', 2))[1]).toEqual({ remove: [dismissal.key] });
});

test('enter in the menu of a row dismissed elsewhere does not send your draft', async () => {
  const { enter, gone, resize, sees, showNeeds, rightClick, type, wasSent } = await open(ALL);

  await resize(160);
  await sees('Reply to Visor...');
  await type('Half a thought');
  await sees('Half a thought');
  await rightClick('Merge PR Change 12');
  await sees("Don't suggest this");
  showNeeds(needsFixture(ALL.slice(1)));
  await gone("Don't suggest this");
  await enter();
  await type(' and the rest');
  await sees('Half a thought and the rest');
  expect(wasSent('messages')).toBe(false);
});

test('shows seven, and the rest once asked', async () => {
  const many = Array.from({ length: 9 }, (_, index) => need(mergeNeed(index + 1)));
  const { press, sees, click, frame } = await open(many);

  await sees('9 need you');
  await press('e', { ctrl: true });
  await sees('Show 2 more');
  expect(await frame()).not.toContain('Change 8');
  await click('Show 2 more');
  await sees('Change 9');
  await click('Show fewer');
  await sees('Show 2 more');
});

test('a chat that starts waiting stays in the list until Visor counts it', async () => {
  const { press, sees, showDashboard, seesIn: _seesIn, gone, showNeeds } = await open([]);
  const later = { ...chatTicket, key: 'chat-3', summary: 'Mend it', question: 'Which one?' };

  await gone('needs you');
  await press('e', { ctrl: true });
  await sees('Sort it');
  showDashboard(dashboardFixture({ chats: [chatTicket, asking, later] }));
  await sees('Mend it');
  showNeeds(needsFixture([itemNeed(asking), itemNeed(later)]));
  await sees('2 need you');
});
