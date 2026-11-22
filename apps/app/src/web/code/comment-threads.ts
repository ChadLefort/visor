import {
  dismissSent,
  keepSent,
  markSent,
  type SentComment,
  useSentComments,
} from '@visor/editor/comments/snippets';
import type { AgentCard, CommentThread, SentCard, ThreadReply } from '@visor/editor/host';
import { conversationFolder } from '@visor/shared/code/file-mentions';
import { conversationsOf } from '@visor/shared/dashboard';
import type { AgentComment, Ticket } from '@visor/shared/types';
import type { FC, ReactNode } from 'react';
import * as z from 'zod/mini';

import { useDashboard } from '@/web/data/dashboard';
import { usePendingChanges } from '@/web/shared/useOptimisticChanges';

type ThreadSource = Pick<Ticket, 'resolvedComments' | 'commentReplies'>;

/** The owner resolving or dismissing one of the agent's comments, with where it is to name it. */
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

  if (action === 'dismiss')
    return {
      ...conversation,
      agentComments: conversation.agentComments?.filter((comment) => comment.id !== id),
      resolvedComments: conversation.resolvedComments?.filter((entry) => entry.id !== id),
      commentReplies: conversation.commentReplies?.filter((reply) => reply.to !== id),
    };

  if (conversation.resolvedComments?.some((entry) => entry.id === id)) return conversation;

  return {
    ...conversation,
    resolvedComments: [...(conversation.resolvedComments ?? []), { id, at }],
  };
};

/** A comment's replies in order, the agent's from its conversation and the owner's as they went. */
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

/**
 * Whether the owner can answer in a thread: it's still open and has a conversation to answer in, and
 * it's the agent's comment or the agent has answered the owner's.
 */
export const takesReply = (by: ThreadReply['by'], thread: CommentThread, conversation: boolean) =>
  conversation &&
  !thread.resolved &&
  (by === 'agent' || thread.replies.some((reply) => reply.by === 'agent'));

const QUOTE_LENGTH = 80;

/** Enough of a comment to name its thread in the message that answers it. */
export const quoted = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim();

  return line.length > QUOTE_LENGTH ? `${line.slice(0, QUOTE_LENGTH - 1)}…` : line;
};

/** What a resolved card reads, in place of where it was sent. */
export const resolvedStatus = ({ resolved }: CommentThread) => {
  if (!resolved) return undefined;

  return resolved.reason ? `Resolved: ${resolved.reason}` : 'Resolved';
};

export const agentLabel = ({ path, line, endLine }: AgentComment) =>
  line === endLine ? `${path}:${line}` : `${path}:${line}-${endLine}`;

type FolderCommentsList = { sent: SentCard[]; agent: AgentCard[] };

/** Sent comments and the agent's in a folder, each with its thread. */
export const folderComments = (
  conversations: readonly Ticket[],
  folder: string | undefined,
  sent: readonly SentComment[],
): FolderCommentsList => ({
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
    .filter((conversation) => folder && conversationFolder(conversation) === folder)
    .flatMap((conversation) =>
      (conversation.agentComments ?? []).map((comment) => ({
        comment,
        conversation,
        thread: threadOf(conversation, comment.id, sent),
      })),
    ),
});

// Changes still on their way show over what the dashboard last said, so its stream can't undo them.
export const useFolderComments = (folder: string | undefined) => {
  const pending = usePendingChanges(AGENT_COMMENT_CHANGES, AgentCommentChangeSchema);

  const conversations = conversationsOf(useDashboard().data).map((conversation) =>
    pending.reduce(applyCommentChange, conversation),
  );

  return folderComments(conversations, folder, useSentComments(folder));
};

/** The same, for the editor, which gets at them through its host. */
export const FolderComments: FC<{
  folder: string;
  children: (comments: FolderCommentsList) => ReactNode;
}> = ({ folder, children }) => children(useFolderComments(folder));

const CodeCommentSchema = z.object({
  id: z.string(),
  path: z.string(),
  line: z.int(),
  text: z.string(),
  note: z.optional(z.string()),
  endLine: z.optional(z.int()),
  whole: z.optional(z.literal(true)),
  replyTo: z.optional(z.object({ id: z.string(), text: z.string() })),
});

const SentInputSchema = z.object({
  folder: z.string(),
  comment: CodeCommentSchema,
  to: z.object({ key: z.string(), summary: z.string() }),
});

const SeedInputSchema = z.object({
  folder: z.string(),
  sent: z.array(
    z.extend(CodeCommentSchema, {
      sentTo: z.string(),
      sentKey: z.optional(z.string()),
      sentAt: z.optional(z.string()),
    }),
  ),
});

/**
 * The iPhone app's changes to the sent comments this page keeps (`code/phone-comments.ts`): one it
 * sent, one it dismissed, and those it kept from before, each checked as it comes in. Sent says where
 * it went.
 */
export const phoneSentComments = {
  sent: (input: unknown) => {
    const { folder, comment, to } = SentInputSchema.parse(input);

    markSent(folder, [comment], to);

    return to.key;
  },
  dismiss: (input: unknown) => {
    const { folder, id } = z.object({ folder: z.string(), id: z.string() }).parse(input);

    dismissSent(folder, id);
  },
  seed: (input: unknown) => {
    const { folder, sent } = SeedInputSchema.parse(input);

    keepSent(folder, sent);
  },
};
