import { useSentComments } from '@visor/editor/comments/snippets';
import type { SentComment } from '@visor/editor/comments/snippets';
import type { AgentCard, CommentThread, SentCard, ThreadReply } from '@visor/editor/host';
import { conversationDirectory } from '@visor/shared/code/file-mentions';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Ticket } from '@visor/shared/types';
import type { FC, ReactNode } from 'react';
import * as z from 'zod/mini';

import { useDashboard } from '~/web/data/dashboard';
import { usePendingChanges } from '~/web/shared/useOptimisticChanges';

type ThreadSource = Pick<Ticket, 'resolvedComments' | 'commentReplies'>;

export const AgentCommentChangeSchema = z.object({
  key: z.string(),
  action: z.enum(['resolve', 'dismiss']),
  id: z.string(),
  label: z.string(),
  at: z.string(),
});

export type AgentCommentChange = z.infer<typeof AgentCommentChangeSchema>;

const AGENT_COMMENT_CHANGES = ['agent-comment'];

/** Each conversation's comment changes wait on each other, and on nothing else. */
export const agentCommentChanges = (key: string) => [...AGENT_COMMENT_CHANGES, key];

type CommentFields = Pick<Ticket, 'key' | 'agentComments' | 'resolvedComments' | 'commentReplies'>;

/** A conversation with the change made, as the server makes it: a dismissed one goes with its thread. */
export const applyCommentChange = <Conversation extends CommentFields>(
  conversation: Conversation,
  { key, action, id, at }: AgentCommentChange,
): Conversation => {
  if (conversation.key !== key) return conversation;

  if (action === 'dismiss') {
    return {
      ...conversation,
      agentComments: conversation.agentComments?.filter((comment) => comment.id !== id),
      resolvedComments: conversation.resolvedComments?.filter((entry) => entry.id !== id),
      commentReplies: conversation.commentReplies?.filter((reply) => reply.to !== id),
    };
  }

  if (conversation.resolvedComments?.some((entry) => entry.id === id)) return conversation;

  return {
    ...conversation,
    resolvedComments: [...(conversation.resolvedComments ?? []), { id, at }],
  };
};

export const threadOf = (
  source: ThreadSource | undefined,
  id: string,
  sent: readonly SentComment[],
): CommentThread => {
  const resolved = source?.resolvedComments?.find((entry) => entry.id === id);

  const replies = [
    ...(source?.commentReplies ?? [])
      .filter(({ to }) => to === id)
      .map(({ id: reply, text, at }): ThreadReply => ({ id: reply, by: 'agent', text, at })),
    ...sent
      .filter(({ replyTo }) => replyTo?.id === id)
      .map(({ id: reply, note, sentAt }): ThreadReply => ({
        id: reply,
        by: 'owner',
        text: note ?? '',
        at: sentAt ?? '',
      })),
  ].toSorted((a, b) => a.at.localeCompare(b.at));

  return { ...(resolved ? { resolved } : {}), replies };
};

export const takesReply = (by: ThreadReply['by'], thread: CommentThread, conversation: boolean) =>
  conversation &&
  !thread.resolved &&
  (by === 'agent' || thread.replies.some((reply) => reply.by === 'agent'));

const QUOTE_LENGTH = 80;

export const quoted = (text: string) => {
  const line = text.replaceAll(/\s+/g, ' ').trim();

  return line.length > QUOTE_LENGTH ? `${line.slice(0, QUOTE_LENGTH - 1)}…` : line;
};

export const resolvedStatus = ({ resolved }: CommentThread) => {
  if (!resolved) return undefined;

  return resolved.reason ? `Resolved: ${resolved.reason}` : 'Resolved';
};

type DirectoryCommentsList = { sent: SentCard[]; agent: AgentCard[] };

export const directoryComments = (
  conversations: readonly Ticket[],
  directory: string | undefined,
  sent: readonly SentComment[],
): DirectoryCommentsList => ({
  sent: sent
    .filter(({ replyTo }) => !replyTo)
    .map((comment) => ({
      comment,
      thread: threadOf(
        conversations.find(({ key }) => key === comment.sentKey),
        comment.id,
        sent,
      ),
    })),
  agent: conversations
    .filter((conversation) => directory && conversationDirectory(conversation) === directory)
    .flatMap((conversation) =>
      (conversation.agentComments ?? []).map((comment) => ({
        comment,
        conversation,
        thread: threadOf(conversation, comment.id, sent),
      })),
    ),
});

// Changes still on their way show over what the dashboard last said, so its stream can't undo them.
export const useDirectoryComments = (directory: string | undefined) => {
  const pending = usePendingChanges(AGENT_COMMENT_CHANGES, AgentCommentChangeSchema);

  const conversations = conversationsOf(useDashboard().data).map((conversation) =>
    pending.reduce(applyCommentChange, conversation),
  );

  return directoryComments(conversations, directory, useSentComments(directory));
};

export const DirectoryComments: FC<{
  folder: string;
  children: (comments: DirectoryCommentsList) => ReactNode;
}> = ({ folder: directory, children }) => children(useDirectoryComments(directory));
