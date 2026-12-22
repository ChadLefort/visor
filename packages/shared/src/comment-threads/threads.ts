import { changedComments } from '../chats/conversation';
import type { CommentChange } from '../chats/conversation';
import type { AgentComment, ResolvedComment, Ticket } from '../chats/ticket';
import type { CodeComment } from '../code/comments';
import { conversationDirectory } from '../code/file-mentions';
import type { SentComment } from './sent-comments';

export type ThreadReply = { id: string; by: 'agent' | 'owner'; text: string; at: string };

export type CommentThread = { resolved?: ResolvedComment; replies: ThreadReply[] };

export type SentCard = { comment: SentComment; thread: CommentThread };

export type AgentCard = { comment: AgentComment; conversation: Ticket; thread: CommentThread };

export type DirectoryComments = { sent: SentCard[]; agent: AgentCard[] };

type ThreadSource = Pick<Ticket, 'resolvedComments' | 'commentReplies'>;

type CommentFields = Pick<Ticket, 'key' | 'agentComments' | 'resolvedComments' | 'commentReplies'>;

export const applyCommentChange = <Conversation extends CommentFields>(
  conversation: Conversation,
  change: CommentChange & { key: string; at: string },
): Conversation =>
  conversation.key === change.key
    ? { ...conversation, ...changedComments(conversation, change, change.at) }
    : conversation;

const threadOf = (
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

export type Replied = Pick<CodeComment, 'id' | 'path' | 'line' | 'text'>;

export const sentRoot = ({ id, path, line, note = '' }: SentComment): Replied => ({
  id,
  path,
  line,
  text: note,
});

export const agentRoot = ({ id, path, endLine, text }: AgentComment): Replied => ({
  id,
  path,
  line: endLine,
  text,
});

export const replyComment = ({ id, path, line, text }: Replied, note: string) => ({
  path,
  line,
  text: '',
  note: note.trim(),
  replyTo: { id, text: quoted(text) },
});

export const resolvedStatus = ({ resolved }: CommentThread) => {
  if (!resolved) return undefined;

  return resolved.reason ? `Resolved: ${resolved.reason}` : 'Resolved';
};

export const sentStatus = ({ comment, thread }: SentCard) =>
  resolvedStatus(thread) ?? `Sent to ${comment.sentTo}`;

export const directoryComments = (
  conversations: readonly Ticket[],
  directory: string | undefined,
  sent: readonly SentComment[],
): DirectoryComments => ({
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
