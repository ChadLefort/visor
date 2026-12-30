import type { QueryClient } from '@tanstack/react-query';
import { feedbackMessage } from '@visor/editor/comments/feedback';
import { markSent, removeSnippets } from '@visor/editor/comments/snippets';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { CodeComment } from '@visor/shared/code/comments';
import { assertFitsMessage } from '@visor/shared/code/feedback';
import { conversationDirectory } from '@visor/shared/code/file-mentions';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { isInVm } from '@visor/shared/vms/in-vm';
import { call } from '@visor/ui/api';

import { conversation as conversationRoutes, keyed } from '~/web/data/conversations';
import { useDashboard } from '~/web/data/dashboard';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { markFeedbackSent, waitingFeedback } from '~/web/shared/review/waiting-feedback';
import { startChat, startSideChat } from '~/web/side-chats/side-chat';

export type Conversation = Pick<Ticket, 'key' | 'summary' | 'status' | 'workspace' | 'repository'>;

const lastOpen = new Map<string, string>();

export const rememberConversation = (directory: string | undefined, key: string) => {
  if (directory) lastOpen.set(directory, key);
};

export const conversationsIn = <T extends Conversation>(
  items: T[],
  directory: string,
  last?: string,
) => {
  const rank = ({ key, status }: Conversation) => {
    if (key === last) return 0;

    return status === 'completed' ? 2 : 1;
  };

  return items
    .filter((item) => conversationDirectory(item) === directory)
    .toSorted((a, b) => rank(a) - rank(b));
};

export const conversationsFrom = (client: QueryClient, directory: string) =>
  conversationsIn(
    conversationsOf(client.getQueryData<Dashboard>(DASHBOARD_KEY)),
    directory,
    lastOpen.get(directory),
  );

export const useConversationsIn = (directory: string) =>
  conversationsIn(conversationsOf(useDashboard().data), directory, lastOpen.get(directory));

export const askTarget = (client: QueryClient, directory: string) =>
  conversationsFrom(client, directory)[0];

export const runningIn = (client: QueryClient, directory: string) => {
  const running = conversationsFrom(client, directory).filter(({ status }) => status === 'running');

  return running.length === 1 ? running[0]?.summary : undefined;
};

type Addressee = { key: string; summary: string };

const takeWaiting = (directory: string | undefined, question: string, key?: string) => {
  const feedback = waitingFeedback(directory, key);
  const { snippets, review } = feedback;
  const comments = review?.comments ?? [];

  return {
    content: feedbackMessage({ typed: question, note: review?.note, comments, snippets }),
    sent: (to: Addressee) => markFeedbackSent(directory, to, feedback),
  };
};

// Sending the same message again keeps its request, so one that went in before its answer was lost
// isn't sent twice, as the composer does.
const unsent = new Map<string, string>();

export const postToConversation = async (client: QueryClient, key: string, content: string) => {
  assertFitsMessage(content);

  const message = `${key}\n${content}`;
  const requestId = unsent.get(message) ?? crypto.randomUUID();

  unsent.set(message, requestId);
  await call(conversationRoutes.messages.$post({ ...keyed(key), json: { content, requestId } }));
  unsent.delete(message);

  void refreshDashboard(client, { conversation: key, streamed: true });
};

export const sendToConversation = async (
  client: QueryClient,
  directory: string | undefined,
  conversation: Addressee,
  question: string,
) => {
  const { content, sent } = takeWaiting(directory, question, conversation.key);

  await postToConversation(client, conversation.key, content);
  sent(conversation);
};

export const askAgent = async (
  client: QueryClient,
  directory: string,
  question: string,
  key?: string,
) => {
  const options = conversationsFrom(client, directory);
  const conversation = options.find((item) => item.key === key) ?? options[0];

  if (!conversation) throw new Error('No conversation in this directory to ask');

  await sendToConversation(client, directory, conversation, question);
  rememberConversation(directory, conversation.key);

  return conversation;
};

const directoryChat = (directory: string, content: string) => ({
  content,
  images: [],
  fileMentions: [],
  folder: directory,
  mode: 'folder' as const,
  ...(isInVm(directory) ? {} : { vm: null }),
});

export const commentMessage = (comment: CodeComment) => {
  const content = feedbackMessage(
    comment.scope && !comment.replyTo
      ? { typed: '', comments: [comment] }
      : { typed: '', snippets: [comment] },
  );

  assertFitsMessage(content);

  return content;
};

export const sendComment = async (
  client: QueryClient,
  directory: string,
  comment: CodeComment,
  to?: Addressee,
) => {
  const content = commentMessage(comment);

  if (to) await postToConversation(client, to.key, content);

  const { key, summary } = to ?? (await startChat(client, directoryChat(directory, content)));

  removeSnippets(directory, [comment]);
  markSent(directory, [comment], { key, summary });
  rememberConversation(directory, key);

  return summary;
};

export const startChatWith = async (client: QueryClient, directory: string, question: string) => {
  const { content, sent } = takeWaiting(directory, question);

  assertFitsMessage(content);

  const chat = await startSideChat(client, directoryChat(directory, content));

  sent(chat);
  rememberConversation(directory, chat.key);

  return chat.summary;
};
