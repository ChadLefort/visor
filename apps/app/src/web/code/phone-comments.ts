import type { QueryClient } from '@tanstack/react-query';
import { snippetLocation } from '@visor/editor/comments/review';
import { dismissSent, keepSent, markSent } from '@visor/editor/comments/snippets';
import type { AgentCard, NativeComments, SentCard } from '@visor/editor/host';
import { type CodeComment, commentEndLine, commentLine } from '@visor/shared/code/comments';

import type { PhoneHost } from '@/web/commands/phone-host';
import { snapshotOptions } from '@/web/data/snapshots';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { assertFitsMessage, feedbackMessage } from '@/web/shared/review/feedback';

import { conversationsFrom } from './ask-agent';
import { quoted, takesReply } from './comment-threads';
import { PhoneInputs, type PhoneMessage, type PhoneThread } from './phone-protocol';

/** Where a comment is, as the app names it: a diff's old side says so. */
const phoneLabel = (
  comment: Pick<CodeComment, 'path' | 'line' | 'endLine' | 'text' | 'whole' | 'oldSide'>,
) => (comment.oldSide ? `${snippetLocation(comment)} (old)` : snippetLocation(comment));

/** The threads the editor or a diff hands over, in the order it has them; the app orders them. */
export const phoneThreads = ({ sent, agent }: { sent: SentCard[]; agent: AgentCard[] }) => [
  ...sent.map(({ comment, thread }): PhoneThread => ({
    id: comment.id,
    by: 'owner',
    path: comment.path,
    first: comment.line,
    last: commentEndLine(comment),
    whole: comment.whole,
    label: phoneLabel(comment),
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

/**
 * The folder's conversations to send a comment to, the diff's own first, as the web's diff sends to
 * it. Its snapshot names it, which the diff has read before it has lines to pick.
 */
const conversationsFor = (client: QueryClient, folder: string, key: string) => {
  const own = client.getQueryData(snapshotOptions(key).queryKey)?.ticket;

  return [own, ...conversationsFrom(client, folder).filter((item) => item.key !== key)].flatMap(
    (conversation) =>
      conversation ? [{ key: conversation.key, summary: conversation.summary }] : [],
  );
};

/** Lines picked on a diff, for the app to write a comment on. */
export const diffComposing = (
  client: QueryClient,
  key: string,
  folder: string,
  comment: CodeComment,
): PhoneMessage => ({
  type: 'compose',
  draft: {
    folder,
    path: comment.path,
    first: comment.line,
    last: commentEndLine(comment),
    text: comment.text,
    note: '',
    ...(comment.oldSide ? { oldSide: comment.oldSide } : {}),
    ...(comment.scope ? { scope: comment.scope } : {}),
  },
  label: phoneLabel(comment),
  conversations: conversationsFor(client, folder, key),
});

/**
 * The message a comment or a reply goes as, the web's own, for the app to send. A new comment on a
 * diff goes as the diff's own comments do, naming its side.
 */
const commentMessage = (input: unknown) => {
  const { path, first, last, text, note, whole, replyTo, oldSide, scope } =
    PhoneInputs.message.parse(input);

  const comment: CodeComment = {
    id: crypto.randomUUID(),
    path,
    line: commentLine({ first, whole }),
    endLine: whole ? 0 : last,
    text,
    note,
    ...(whole ? { whole } : {}),
    ...(replyTo ? { replyTo: { id: replyTo.id, text: quoted(replyTo.text) } } : {}),
    ...(oldSide ? { oldSide } : {}),
    ...(scope ? { scope } : {}),
  };

  const content = feedbackMessage(
    scope && !replyTo ? { typed: '', comments: [comment] } : { typed: '', snippets: [comment] },
  );

  assertFitsMessage(content);

  return { content, comment };
};

/**
 * What the iPhone app asks of the page about comments: the message one goes as, and the changes to
 * the sent comments this page keeps, one it sent, one it dismissed, and those it kept from before.
 */
export const phoneCommentMethods = (
  client: QueryClient,
  reveal: (thread: { line: number; id?: string | undefined }) => void,
) => ({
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
  reveal: (input: unknown) => reveal(PhoneInputs.reveal.parse(input)),
});
