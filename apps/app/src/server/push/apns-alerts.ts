import type { Dashboard } from '@visor/shared/dashboard';
import { notificationUrl } from '@visor/shared/notices';
import {
  APNS_ALERT_LIFETIME_S,
  type ApnsAlertContent,
  type ApnsCategory,
  type ApnsRelayRequest,
  type PushNotice,
} from '@visor/shared/push';
import { needsOwnerDecision, type Ticket } from '@visor/shared/types';

import type { ApnsDevice } from './config';
import { sealAlert } from './envelope';
import { chatNoticePath } from './notices';

/** An alert before it's sealed for one phone: what it shows, and what a tap or button acts on. */
export type Alert = {
  collapseId: string;
  content: Omit<ApnsAlertContent, 'exp'>;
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
    content: {
      title: notice.title,
      body: notice.body,
      threadId: conversation?.key ?? notice.tag,
      ...(category ? { category } : {}),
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
  content: {
    title: notice.title,
    body: notice.body,
    threadId: tag,
    ...(notice.category ? { category: notice.category } : {}),
    ...(notice.promptId ? { promptId: notice.promptId } : {}),
    url,
  },
});

/**
 * An alert as the relay takes it for one phone: sealed with that phone's key, so only it can read
 * what it says or act on it, and with the credential the relay gave that phone.
 */
export const alertRequest = (
  { collapseId, content }: Alert,
  phone: ApnsDevice,
  now: number,
): Extract<ApnsRelayRequest, { type: 'alert' }> => ({
  type: 'alert',
  token: phone.token,
  environment: phone.environment,
  credential: phone.relayCredential,
  enc: sealAlert(
    { ...content, exp: Math.floor(now / 1000) + APNS_ALERT_LIFETIME_S },
    phone.pushKey,
  ),
  collapseId,
});
