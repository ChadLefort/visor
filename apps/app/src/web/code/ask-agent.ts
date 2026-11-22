import type { QueryClient } from '@tanstack/react-query';
import { conversationFolder } from '@visor/shared/code/file-mentions';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';
import { call } from '@visor/ui/api';

import { conversation as conversationRoutes, keyed } from '@/web/data/conversations';
import { useDashboard } from '@/web/data/dashboard';
import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { assertFitsMessage, feedbackMessage } from '@/web/shared/review/feedback';
import { markFeedbackSent, waitingFeedback } from '@/web/shared/review/waiting-feedback';
import { startSideChat } from '@/web/side-chats/side-chat';

export type Conversation = Pick<Ticket, 'key' | 'summary' | 'status' | 'workspace' | 'repository'>;

const lastOpen = new Map<string, string>();

/** Notes the conversation the owner last had open in a folder, which is asked first. */
export const rememberConversation = (folder: string | undefined, key: string) => {
  if (folder) lastOpen.set(folder, key);
};

/**
 * What's actually working in this folder, so a ticket in its own worktree isn't one of its
 * repository's. The one last open comes first and finished ones last.
 */
export const conversationsIn = <T extends Conversation>(
  items: T[],
  folder: string,
  last?: string,
) => {
  const rank = ({ key, status }: Conversation) => {
    if (key === last) return 0;

    return status === 'completed' ? 2 : 1;
  };

  return items
    .filter((item) => conversationFolder(item) === folder)
    .toSorted((a, b) => rank(a) - rank(b));
};

/** The conversations in a folder, as the dashboard last had them, the one to ask first. */
export const conversationsFrom = (client: QueryClient, folder: string) =>
  conversationsIn(
    conversationsOf(client.getQueryData<Dashboard>(DASHBOARD_KEY)),
    folder,
    lastOpen.get(folder),
  );

export const useConversationsIn = (folder: string) =>
  conversationsIn(conversationsOf(useDashboard().data), folder, lastOpen.get(folder));

/** Where a question from this folder goes, unless the owner picks another. */
export const askTarget = (client: QueryClient, folder: string) =>
  conversationsFrom(client, folder)[0];

/** The conversation running in this folder. With more than one, there's no saying which. */
export const runningIn = (client: QueryClient, folder: string) => {
  const running = conversationsFrom(client, folder).filter(({ status }) => status === 'running');

  return running.length === 1 ? running[0]?.summary : undefined;
};

type Addressee = { key: string; summary: string };

// The question, then everything waiting for this folder and, in a ticket, its diff comments.
const takeWaiting = (folder: string | undefined, question: string, key?: string) => {
  const feedback = waitingFeedback(folder, key);
  const { snippets, review } = feedback;
  const comments = review?.comments ?? [];

  return {
    content: feedbackMessage({ typed: question, note: review?.note, comments, snippets }),
    sent: (to: Addressee) => markFeedbackSent(folder, to, feedback),
  };
};

// Sending the same message again keeps its request, so one that went in before its answer was lost
// isn't sent twice, as the composer does.
const unsent = new Map<string, string>();

/** Sends a message the app wrote for the owner, like a comment, to this conversation. */
export const postToConversation = async (client: QueryClient, key: string, content: string) => {
  assertFitsMessage(content);

  const message = `${key}\n${content}`;
  const requestId = unsent.get(message) ?? crypto.randomUUID();

  unsent.set(message, requestId);
  await call(conversationRoutes.messages.$post({ ...keyed(key), json: { content, requestId } }));
  unsent.delete(message);

  void refreshDashboard(client, { conversation: key, streamed: true });
};

/** Sends the question and what's waiting to this conversation. */
export const sendToConversation = async (
  client: QueryClient,
  folder: string | undefined,
  conversation: Addressee,
  question: string,
) => {
  const { content, sent } = takeWaiting(folder, question, conversation.key);

  await postToConversation(client, conversation.key, content);
  sent(conversation);
};

/** Sends a question with what's waiting for this folder, and says which conversation it went to. */
export const askAgent = async (
  client: QueryClient,
  folder: string,
  question: string,
  key?: string,
) => {
  const options = conversationsFrom(client, folder);
  const conversation = options.find((item) => item.key === key) ?? options[0];

  if (!conversation) throw new Error('No conversation in this folder to ask');

  await sendToConversation(client, folder, conversation, question);
  rememberConversation(folder, conversation.key);

  return conversation;
};

/**
 * Starts a side chat in this folder with the question and what's waiting, and says what it's
 * called.
 */
export const startChatWith = async (client: QueryClient, folder: string, question: string) => {
  const { content, sent } = takeWaiting(folder, question);

  assertFitsMessage(content);

  const chat = await startSideChat(client, {
    content,
    images: [],
    fileMentions: [],
    folder,
    mode: 'folder',
  });

  sent(chat);
  rememberConversation(folder, chat.key);

  return chat.summary;
};
