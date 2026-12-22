import type { FileDiffMetadata } from '@pierre/diffs';
import { dismissSent } from '@visor/editor/comments/snippets';
import { placeThreads } from '@visor/shared/comment-threads/place-threads';
import type { DirectoryComments } from '@visor/shared/comment-threads/threads';
import type { DiffScope } from '@visor/shared/git/diff-scopes';

import { AgentCommentCard, SentCommentCard } from '~/web/code/CommentCards';

import type { DiffThread } from './DiffBrowser';
import { diffLineText } from './review';

type DiffPlace = { files: readonly FileDiffMetadata[]; scope: DiffScope };

export const placeComments = ({ files, scope }: DiffPlace, comments: DirectoryComments) =>
  placeThreads(
    {
      scope,
      shows: (path, side, line) => {
        const file = files.find(({ name }) => name === path);

        return file !== undefined && diffLineText(file, side, line) !== undefined;
      },
    },
    comments,
  );

export type DiffComments = ReturnType<typeof placeComments>;

export const markedThreads = ({ sent, agent }: DiffComments): DiffThread[] =>
  [...sent, ...agent].map(({ card, spot }) => ({ id: card.comment.id, ...spot }));

export const diffThreads = (directory: string | undefined, comments: DiffComments): DiffThread[] =>
  directory ? cardThreads(directory, comments) : [];

const cardThreads = (directory: string, { sent, agent }: DiffComments): DiffThread[] => [
  ...sent.map(({ card: { comment, thread }, spot }) => ({
    id: comment.id,
    ...spot,
    content: (
      <SentCommentCard
        folder={directory}
        comment={comment}
        thread={thread}
        onDismiss={() => dismissSent(directory, comment.id)}
      />
    ),
  })),
  ...agent.map(({ card: { comment, conversation, thread }, spot }) => ({
    id: comment.id,
    ...spot,
    content: (
      <AgentCommentCard
        folder={directory}
        comment={comment}
        conversation={conversation}
        thread={thread}
      />
    ),
  })),
];
