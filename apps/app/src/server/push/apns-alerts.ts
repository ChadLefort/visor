import type { Dashboard } from '@visor/shared/dashboard';
import { notificationUrl } from '@visor/shared/notices';
import type { ApnsCategory, PushNotice } from '@visor/shared/push';
import { needsOwnerDecision, type Ticket } from '@visor/shared/types';

import type { ApnsMessage } from './apns';

/** The conversation a notice opens, found by the path its notice was given. */
export const noticeConversation = (dashboard: Dashboard, path: string) =>
  dashboard.tickets.find((ticket) => notificationUrl({ ticket: ticket.key }) === path) ??
  dashboard.chats?.find((chat) => `/chat/${encodeURIComponent(chat.key)}` === path);

/**
 * Which actions fit what the conversation needs now. A wait in one of its runs has none, since an
 * action here would reach the conversation and not the run.
 */
export const categoryOf = (ticket: Ticket): ApnsCategory | undefined => {
  if (ticket.runsWaiting?.length && !needsOwnerDecision(ticket)) return undefined;

  if (ticket.status === 'approval') return 'VISOR_APPROVAL';

  if (ticket.status === 'blocked') return 'VISOR_BLOCKED';

  if (ticket.status === 'waiting' && ticket.question) return 'VISOR_QUESTION';

  return 'VISOR_FINISHED';
};

/**
 * A notice as an APNs alert: grouped by conversation, with the actions its state allows, and the
 * conversation's key and the notice's path so a tap opens it. Reminders and model notices carry
 * only the path.
 */
export const alertMessage = (notice: PushNotice, conversation?: Ticket): ApnsMessage => {
  const category = conversation ? categoryOf(conversation) : notice.category;

  return {
    type: 'alert',
    collapseId: notice.tag,
    payload: {
      aps: {
        alert: { title: notice.title, body: notice.body },
        sound: 'default',
        'thread-id': conversation?.key ?? notice.tag,
        ...(category ? { category } : {}),
      },
      ...(conversation ? { key: conversation.key } : {}),
      path: notice.path,
    },
  };
};

/**
 * A linked instance's notice, with its name and a link back to it. Conversation notices omit
 * actions because their keys belong to that instance, while notices carrying an explicit category
 * (such as blocked Rex panes) keep it so the phone can act directly on that linked instance.
 */
export const relayedMessage = (notice: PushNotice, url: string, tag: string): ApnsMessage => ({
  type: 'alert',
  collapseId: tag,
  payload: {
    aps: {
      alert: { title: notice.title, body: notice.body },
      sound: 'default',
      'thread-id': tag,
      ...(notice.category ? { category: notice.category } : {}),
    },
    url,
  },
});
