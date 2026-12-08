import type { QueryClient } from '@tanstack/react-query';
import { snippetLocation } from '@visor/editor/comments/review';
import { dismissSent, markSent } from '@visor/editor/comments/snippets';
import type { AgentCard, NativeComments, SentCard } from '@visor/editor/host';
import { commentEndLine, commentLine } from '@visor/shared/code/comments';
import type { CodeComment } from '@visor/shared/code/comments';

import { snapshotOptions } from '~/web/data/snapshots';
import { refreshDashboard } from '~/web/data/update-dashboard';
import type { PhoneHost } from '~/web/phone-host/phone-host';
import { assertFitsMessage, feedbackMessage } from '~/web/shared/review/feedback';

import { conversationsFrom } from './ask-agent';
import { quoted, takesReply } from './comment-threads';
import { PhoneInputs } from './phone-protocol';
import type { PhoneMessage, PhoneThread } from './phone-protocol';

const phoneLabel = (
  comment: Pick<CodeComment, 'path' | 'line' | 'endLine' | 'text' | 'whole' | 'oldSide'>,
) => (comment.oldSide ? `${snippetLocation(comment)} (old)` : snippetLocation(comment));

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

export const phoneComments = (
  client: QueryClient,
  { tell, report }: Pick<PhoneHost, 'tell' | 'report'>,
): NativeComments => ({
  show: (directory, path, cards) =>
    report({ type: 'comments', folder: directory, path, threads: phoneThreads(cards) }),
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

const conversationsFor = (client: QueryClient, directory: string, key: string) => {
  const own = client.getQueryData(snapshotOptions(key).queryKey)?.ticket;

  return [own, ...conversationsFrom(client, directory).filter((item) => item.key !== key)].flatMap(
    (conversation) =>
      conversation ? [{ key: conversation.key, summary: conversation.summary }] : [],
  );
};

export const diffComposing = (
  client: QueryClient,
  key: string,
  directory: string,
  comment: CodeComment,
): PhoneMessage => ({
  type: 'compose',
  draft: {
    folder: directory,
    path: comment.path,
    first: comment.line,
    last: commentEndLine(comment),
    text: comment.text,
    note: '',
    ...(comment.oldSide ? { oldSide: comment.oldSide } : {}),
    ...(comment.scope ? { scope: comment.scope } : {}),
  },
  label: phoneLabel(comment),
  conversations: conversationsFor(client, directory, key),
});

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

export const phoneCommentMethods = (
  client: QueryClient,
  reveal: (thread: { line: number; id?: string | undefined }) => void,
) => ({
  message: commentMessage,
  sent: (input: unknown) => {
    const { folder: directory, comment, to } = PhoneInputs.sent.parse(input);

    markSent(directory, [comment], to);
    void refreshDashboard(client, { conversation: to.key, streamed: true });
  },
  dismiss: (input: unknown) => {
    const { folder: directory, id } = PhoneInputs.dismiss.parse(input);

    dismissSent(directory, id);
  },
  refresh: () => refreshDashboard(client),
  reveal: (input: unknown) => reveal(PhoneInputs.reveal.parse(input)),
});
