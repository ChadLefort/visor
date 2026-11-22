import type { QueryClient } from '@tanstack/react-query';
import type { AgentCard, NativeComments, SentCard, ThreadReply } from '@visor/editor/host';
import { type CodeComment, commentEndLine } from '@visor/shared/code/comments';
import type { ResolvedComment } from '@visor/shared/types';
import * as z from 'zod/mini';

import { refreshDashboard } from '@/web/data/update-dashboard';
import { assertFitsMessage, feedbackMessage } from '@/web/shared/review/feedback';

import { conversationsFrom } from './ask-agent';
import { phoneSentComments, quoted } from './comment-threads';

/** A comment thread on the open file, as the iPhone app reads it to draw it. */
type PhoneThread = {
  id: string;
  by: ThreadReply['by'];
  path: string;
  first: number;
  last: number;
  whole?: true | undefined;
  text: string;
  /** The lines it's about, as they read when it was written. The agent's don't carry them. */
  quote: string;
  at?: string | undefined;
  conversation?: { key: string; summary: string } | undefined;
  resolved?: ResolvedComment | undefined;
  replies: ThreadReply[];
};

/** The threads the editor hands over, in the order it has them; the app orders them. */
export const phoneThreads = ({ sent, agent }: { sent: SentCard[]; agent: AgentCard[] }) => [
  ...sent.map(({ comment, thread }): PhoneThread => ({
    id: comment.id,
    by: 'owner',
    path: comment.path,
    first: comment.line,
    last: commentEndLine(comment),
    whole: comment.whole,
    text: comment.note ?? '',
    quote: comment.text,
    at: comment.sentAt,
    conversation: comment.sentKey ? { key: comment.sentKey, summary: comment.sentTo } : undefined,
    resolved: thread.resolved,
    replies: thread.replies,
  })),
  ...agent.map(({ comment, conversation, thread }): PhoneThread => ({
    id: comment.id,
    by: 'agent',
    path: comment.path,
    first: comment.line,
    last: comment.endLine,
    text: comment.text,
    quote: '',
    at: comment.at,
    conversation: { key: conversation.key, summary: conversation.summary },
    resolved: thread.resolved,
    replies: thread.replies,
  })),
];

/**
 * The editor's comments, handed to the iPhone app to draw and write in its own sheets. Each report
 * carries the folder's sent comments too, which the app keeps: the page's storage goes with its
 * screen.
 */
export const phoneComments = (
  client: QueryClient,
  tell: (message: unknown) => void,
): NativeComments => {
  let last = '';

  return {
    show: (folder, path, cards, kept) => {
      const report = JSON.stringify({
        type: 'comments',
        folder,
        path,
        threads: phoneThreads(cards),
        kept,
      });

      if (report === last) return;

      last = report;
      tell(JSON.parse(report));
    },
    compose: (draft) =>
      tell({
        type: 'compose',
        draft,
        conversations: conversationsFrom(client, draft.folder).map(({ key, summary }) => ({
          key,
          summary,
        })),
      }),
    open: (ids) => tell({ type: 'open', ids }),
  };
};

const MessageInputSchema = z.object({
  path: z.string().check(z.minLength(1)),
  first: z.int(),
  last: z.int(),
  text: z.string(),
  note: z.string().check(z.trim(), z.minLength(1)),
  whole: z.optional(z.literal(true)),
  replyTo: z.optional(z.object({ id: z.string(), text: z.string() })),
});

/** The message a comment or a reply goes as, the web's own, for the app to send. */
const commentMessage = (input: unknown) => {
  const { path, first, last, text, note, whole, replyTo } = MessageInputSchema.parse(input);

  const comment: CodeComment = {
    id: crypto.randomUUID(),
    path,
    line: whole ? 0 : first,
    endLine: whole ? 0 : last,
    text,
    note,
    ...(whole ? { whole } : {}),
    ...(replyTo ? { replyTo: { id: replyTo.id, text: quoted(replyTo.text) } } : {}),
  };

  const content = feedbackMessage({ typed: '', snippets: [comment] });

  assertFitsMessage(content);

  return { content, comment };
};

/** What the iPhone app asks of the page about comments, each checked as it comes in. */
export const phoneCommentMethods = (client: QueryClient, reveal: (line: number) => void) => ({
  ...phoneSentComments,
  message: commentMessage,
  sent: (input: unknown) =>
    void refreshDashboard(client, { conversation: phoneSentComments.sent(input), streamed: true }),
  refresh: () => refreshDashboard(client),
  reveal: (input: unknown) => reveal(z.object({ line: z.int().check(z.gt(0)) }).parse(input).line),
});
