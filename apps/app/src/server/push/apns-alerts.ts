import type { Dashboard } from '@visor/shared/dashboard';
import { notificationUrl } from '@visor/shared/notices';
import {
  APNS_SIGNATURE_LIFETIME_S,
  type ApnsCategory,
  type ApnsSignedFields,
  type PushNotice,
} from '@visor/shared/push';
import { needsOwnerDecision, type Ticket } from '@visor/shared/types';

import type { ApnsMessage } from './apns';
import { chatNoticePath } from './notices';
import { signatureOf } from './signature';

/** An alert before it's signed for one phone: what it shows, and what a tap or button acts on. */
export type Alert = {
  collapseId: string;
  aps: {
    alert: { title: string; body: string };
    sound: 'default';
    'thread-id': string;
    category?: ApnsCategory;
  };
  fields: Omit<ApnsSignedFields, 'category' | 'exp'>;
};

export const noticeConversation = (dashboard: Dashboard, path: string) =>
  dashboard.tickets.find((ticket) => notificationUrl({ ticket: ticket.key }) === path) ??
  dashboard.chats?.find((chat) => chatNoticePath(chat.key) === path);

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
 * conversation's key and the notice's path so a tap opens it. An approval names the stage it asks
 * for, so its button can't start a later one. Reminders and model notices carry only the path.
 */
export const alertMessage = (notice: PushNotice, conversation?: Ticket): Alert => {
  const category = conversation ? categoryOf(conversation) : notice.category;

  return {
    collapseId: notice.tag,
    aps: {
      alert: { title: notice.title, body: notice.body },
      sound: 'default',
      'thread-id': conversation?.key ?? notice.tag,
      ...(category ? { category } : {}),
    },
    fields: {
      ...(conversation ? { key: conversation.key } : {}),
      ...(conversation && category === 'VISOR_APPROVAL' ? { stage: conversation.stage } : {}),
      path: notice.path,
      ...(notice.promptId ? { promptId: notice.promptId } : {}),
    },
  };
};

/**
 * A linked instance's notice, with its name and a link back to it. Conversation notices omit
 * actions because their keys belong to that instance, while notices carrying an explicit category
 * (such as blocked Rex panes) keep it so the phone can act directly on that linked instance.
 */
export const relayedMessage = (notice: PushNotice, url: string, tag: string): Alert => ({
  collapseId: tag,
  aps: {
    alert: { title: notice.title, body: notice.body },
    sound: 'default',
    'thread-id': tag,
    ...(notice.category ? { category: notice.category } : {}),
  },
  fields: { ...(notice.promptId ? { promptId: notice.promptId } : {}), url },
});

/** An alert as one phone takes it, signed with that phone's key so it acts on nothing else. */
export const signedAlert = ({ collapseId, aps, fields }: Alert, pushKey: string, now: number) => {
  const exp = Math.floor(now / 1000) + APNS_SIGNATURE_LIFETIME_S;
  const sig = signatureOf({ ...fields, category: aps.category, exp }, pushKey);

  return { type: 'alert', collapseId, payload: { aps, ...fields, exp, sig } } satisfies ApnsMessage;
};
