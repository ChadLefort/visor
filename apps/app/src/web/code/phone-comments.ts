import type { QueryClient } from '@tanstack/react-query';
import { snippetLocation } from '@visor/editor/comments/review';
import { dismissSent, keepSent, markSent } from '@visor/editor/comments/snippets';
import type { AgentCard, NativeComments, SentCard } from '@visor/editor/host';
import { type CodeComment, commentEndLine, commentLine } from '@visor/shared/code/comments';

import type { PhoneHost } from '@/web/commands/phone-host';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { assertFitsMessage, feedbackMessage } from '@/web/shared/review/feedback';

import { conversationsFrom } from './ask-agent';
import { quoted, takesReply } from './comment-threads';
import { PhoneInputs, type PhoneThread } from './phone-protocol';

/** The threads the editor hands over, in the order it has them; the app orders them. */
export const phoneThreads = ({ sent, agent }: { sent: SentCard[]; agent: AgentCard[] }) => [
  ...sent.map(({ comment, thread }): PhoneThread => ({
    id: comment.id,
    by: 'owner',
    path: comment.path,
    first: comment.line,
    last: commentEndLine(comment),
    whole: comment.whole,
    label: snippetLocation(comment),
    text: comment.note ?? '',
    quote: comment.text,
    at: comment.sentAt,
    conversation: comment.sentKey ? { key: comment.sentKey, summary: comment.sentTo } : undefined,
    resolved: thread.resolved,
    replies: thread.replies,
    replyable: takesReply('owner', thread, Boolean(comment.sentKey)),
  })),
  ...agent.map(({ comment, conversation, thread }): PhoneThread => ({
    id: comment.id,
    by: 'agent',
    path: comment.path,
    first: comment.line,
    last: comment.endLine,
    label: snippetLocation(comment),
    text: comment.text,
    quote: '',
    at: comment.at,
    conversation: { key: conversation.key, summary: conversation.summary },
    resolved: thread.resolved,
    replies: thread.replies,
    replyable: takesReply('agent', thread, true),
  })),
];

/**
 * The editor's comments, handed to the iPhone app to draw and write in its own sheets. Each report
 * carries the folder's sent comments too, which the app keeps: the page's storage goes with its
 * screen.
 */
export const phoneComments = (
  client: QueryClient,
  { tell, report }: Pick<PhoneHost, 'tell' | 'report'>,
): NativeComments => ({
  show: (folder, path, cards, kept) =>
    report({ type: 'comments', folder, path, threads: phoneThreads(cards), kept }),
  compose: (draft) =>
    tell({
      type: 'compose',
      draft,
      label: snippetLocation({ ...draft, line: draft.first, endLine: draft.last }),
      conversations: conversationsFrom(client, draft.folder).map(({ key, summary }) => ({
        key,
        summary,
      })),
    }),
  open: (ids) => tell({ type: 'open', ids: [...ids] }),
});

/** The message a comment or a reply goes as, the web's own, for the app to send. */
const commentMessage = (input: unknown) => {
  const { path, first, last, text, note, whole, replyTo } = PhoneInputs.message.parse(input);

  const comment: CodeComment = {
    id: crypto.randomUUID(),
    path,
    line: commentLine({ first, whole }),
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

/**
 * What the iPhone app asks of the page about comments: the message one goes as, and the changes to
 * the sent comments this page keeps, one it sent, one it dismissed, and those it kept from before.
 */
export const phoneCommentMethods = (client: QueryClient, reveal: (line: number) => void) => ({
  message: commentMessage,
  sent: (input: unknown) => {
    const { folder, comment, to } = PhoneInputs.sent.parse(input);

    markSent(folder, [comment], to);
    void refreshDashboard(client, { conversation: to.key, streamed: true });
  },
  dismiss: (input: unknown) => {
    const { folder, id } = PhoneInputs.dismiss.parse(input);

    dismissSent(folder, id);
  },
  seed: (input: unknown) => {
    const { folder, sent } = PhoneInputs.seed.parse(input);

    keepSent(folder, sent);
  },
  refresh: () => refreshDashboard(client),
  reveal: (input: unknown) => reveal(PhoneInputs.reveal.parse(input).line),
});
