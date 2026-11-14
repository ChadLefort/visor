import type { FileDiffMetadata } from '@pierre/diffs';
import { dismissSent } from '@visor/editor/comments/snippets';
import type { AgentCard, SentCard } from '@visor/editor/host';
import { commentEndLine } from '@visor/shared/code/comments';
import type { DiffScope } from '@visor/shared/types';

import { useFolderComments } from '@/web/code/comment-threads';
import { AgentCommentCard, SentCommentCard } from '@/web/code/CommentCards';

import type { DiffThread } from './DiffBrowser';
import { diffLineText } from './review';

/** The last of these lines the diff shows, which is where the card goes, if it shows any. */
export const shownLine = (
  file: FileDiffMetadata | undefined,
  side: 'old' | 'new',
  first: number,
  last: number,
) => {
  if (!file) return undefined;

  for (let line = last; line >= first; line -= 1)
    if (diffLineText(file, side, line) !== undefined) return line;

  return undefined;
};

type DiffPlace = { folder: string; files: readonly FileDiffMetadata[]; scope: DiffScope };

const fileNamed = (files: DiffPlace['files'], name: string) =>
  files.find((file) => file.name === name);

const sentThread = (
  { folder, files, scope }: DiffPlace,
  { comment, thread }: SentCard,
): DiffThread[] => {
  // An old side's lines only mean something in the comparison they were written in.
  if (comment.whole || (comment.oldSide && comment.oldSide !== scope)) return [];

  const side = comment.oldSide ? 'old' : 'new';
  const last = commentEndLine(comment);
  const line = shownLine(fileNamed(files, comment.path), side, comment.line, last);

  if (line === undefined) return [];

  const content = (
    <SentCommentCard
      folder={folder}
      comment={comment}
      thread={thread}
      onDismiss={() => dismissSent(folder, comment.id)}
    />
  );

  return [{ id: comment.id, file: comment.path, side, line, content }];
};

const agentThread = (
  { folder, files }: DiffPlace,
  { comment, conversation, thread }: AgentCard,
): DiffThread[] => {
  const line = shownLine(fileNamed(files, comment.path), 'new', comment.line, comment.endLine);

  if (line === undefined) return [];

  const content = (
    <AgentCommentCard
      folder={folder}
      comment={comment}
      conversation={conversation}
      thread={thread}
    />
  );

  return [{ id: comment.id, file: comment.path, side: 'new', line, content }];
};

/** Sent comments and the agent's on the lines this diff shows, as threads among its lines. */
export const useCommentDiffThreads = (
  folder: string | undefined,
  files: readonly FileDiffMetadata[],
  scope: DiffScope,
): DiffThread[] => {
  const { sent, agent } = useFolderComments(folder);

  if (!folder) return [];

  const place = { folder, files, scope };

  return [
    ...sent.flatMap((card) => sentThread(place, card)),
    ...agent.flatMap((card) => agentThread(place, card)),
  ];
};
