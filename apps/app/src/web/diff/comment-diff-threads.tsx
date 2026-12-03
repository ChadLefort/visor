import type { FileDiffMetadata } from '@pierre/diffs';
import { dismissSent } from '@visor/editor/comments/snippets';
import type { AgentCard, SentCard } from '@visor/editor/host';
import { commentEndLine } from '@visor/shared/code/comments';
import type { DiffScope } from '@visor/shared/types';

import { useDirectoryComments } from '~/web/code/comment-threads';
import { AgentCommentCard, SentCommentCard } from '~/web/code/CommentCards';

import type { DiffThread } from './DiffBrowser';
import { diffLineText } from './review';

export const shownLine = (
  file: FileDiffMetadata | undefined,
  side: 'old' | 'new',
  first: number,
  last: number,
) => {
  if (!file) return undefined;

  for (let line = last; line >= first; line -= 1) {
    if (diffLineText(file, side, line) !== undefined) return line;
  }

  return undefined;
};

type DiffPlace = { files: readonly FileDiffMetadata[]; scope: DiffScope };

type Spot = Pick<DiffThread, 'file' | 'side' | 'line'>;

const fileNamed = (files: DiffPlace['files'], name: string) =>
  files.find((file) => file.name === name);

const sentSpot = ({ files, scope }: DiffPlace, { comment }: SentCard): Spot | undefined => {
  // An old side's lines only mean something in the comparison they were written in.
  if (comment.whole || (comment.oldSide && comment.oldSide !== scope)) return undefined;

  const side = comment.oldSide ? 'old' : 'new';
  const last = commentEndLine(comment);
  const line = shownLine(fileNamed(files, comment.path), side, comment.line, last);

  return line === undefined ? undefined : { file: comment.path, side, line };
};

const agentSpot = ({ files }: DiffPlace, { comment }: AgentCard): Spot | undefined => {
  const line = shownLine(fileNamed(files, comment.path), 'new', comment.line, comment.endLine);

  return line === undefined ? undefined : { file: comment.path, side: 'new', line };
};

const placed = <Card,>(cards: Card[], spotOf: (card: Card) => Spot | undefined) =>
  cards.flatMap((card) => {
    const spot = spotOf(card);

    return spot ? [{ card, spot }] : [];
  });

export const placeComments = (
  place: DiffPlace,
  { sent, agent }: { sent: SentCard[]; agent: AgentCard[] },
) => ({
  sent: placed(sent, (card) => sentSpot(place, card)),
  agent: placed(agent, (card) => agentSpot(place, card)),
});

export type DiffComments = ReturnType<typeof placeComments>;

export const useDiffComments = (
  directory: string | undefined,
  files: readonly FileDiffMetadata[],
  scope: DiffScope,
) => placeComments({ files, scope }, useDirectoryComments(directory));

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
