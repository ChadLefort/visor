import type { QueryClient } from '@tanstack/react-query';
import { feedbackMessage } from '@visor/editor/comments/feedback';
import { dismissSent, markSent } from '@visor/editor/comments/snippets';
import type { CommentSheets, NativeComments } from '@visor/editor/host';
import { commentEndLine, commentLine } from '@visor/shared/code/comments';
import type { CodeComment } from '@visor/shared/code/comments';
import { commentChipLabel, snippetLocation } from '@visor/shared/code/review';
import { quoted, takesReply } from '@visor/shared/comment-threads/threads';
import type { DirectoryComments } from '@visor/shared/comment-threads/threads';

import { snapshotOptions } from '~/web/data/snapshots';
import { refreshDashboard } from '~/web/data/update-dashboard';
import type { PhoneHost } from '~/web/phone-host/phone-host';

import { commentMessage, conversationsFrom } from './ask-agent';
import { PhoneInputs } from './phone-protocol';
import type { PhoneMessage, PhoneThread } from './phone-protocol';

export const phoneThreads = ({ sent, agent }: DirectoryComments) => [
  ...sent.map(({ comment, thread }): PhoneThread => ({
    id: comment.id,
    by: 'owner',
    path: comment.path,
    first: comment.line,
    last: commentEndLine(comment),
    whole: comment.whole,
    label: commentChipLabel(comment),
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

const commentSheets = (client: QueryClient, tell: PhoneHost['tell']): CommentSheets => ({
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

export const phoneComments = (
  client: QueryClient,
  { tell, report }: Pick<PhoneHost, 'tell' | 'report'>,
  inline: boolean,
): NativeComments => ({
  show: (directory, path, cards) =>
    report({ type: 'comments', folder: directory, path, threads: phoneThreads(cards) }),
  ...(inline ? {} : { sheets: commentSheets(client, tell) }),
  attach: (directory, snippet) =>
    tell({
      type: 'snippet',
      folder: directory,
      id: snippet.id,
      label: snippetLocation(snippet),
      text: snippet.note ?? snippet.text,
      content: feedbackMessage({ typed: '', snippets: [snippet] }),
    }),
});

export const conversationsFor = (client: QueryClient, directory: string, key: string) => {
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
  label: commentChipLabel(comment),
  conversations: conversationsFor(client, directory, key),
});

export const writtenComment = (input: unknown): CodeComment => {
  const { path, first, last, text, note, whole, replyTo, oldSide, scope } =
    PhoneInputs.message.parse(input);

  return {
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
};

const writtenMessage = (input: unknown) => {
  const comment = writtenComment(input);

  return { content: commentMessage(comment), comment };
};

export const phoneCommentMethods = (
  client: QueryClient,
  reveal: (thread: { line: number; id?: string | undefined }) => void,
) => ({
  message: writtenMessage,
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
