import { commentEndLine } from '../code/comments';
import type { CodeComment } from '../code/comments';
import type { AgentCard, DirectoryComments, SentCard } from './threads';

type Side = 'old' | 'new';

export type DiffPlace = {
  scope: string;
  commit?: string;
  shows: (path: string, side: Side, line: number) => boolean;
};

export type Spot = { file: string; side: Side; line: number };

const spotOn = (
  { shows }: DiffPlace,
  file: string,
  side: Side,
  { first, last }: { first: number; last: number },
): Spot | undefined => {
  for (let line = last; line >= first; line -= 1) {
    if (shows(file, side, line)) return { file, side, line };
  }

  return undefined;
};

export const commentSpot = (place: DiffPlace, comment: CodeComment): Spot | undefined => {
  if (comment.whole || comment.commit !== place.commit) return undefined;

  if (comment.oldSide && comment.oldSide !== place.scope) return undefined;

  return spotOn(place, comment.path, comment.oldSide ? 'old' : 'new', {
    first: comment.line,
    last: commentEndLine(comment),
  });
};

const agentSpot = (place: DiffPlace, { path, line, endLine }: AgentCard['comment']) =>
  place.commit === undefined
    ? spotOn(place, path, 'new', { first: line, last: endLine })
    : undefined;

const placed = <Card>(cards: Card[], spotOf: (card: Card) => Spot | undefined) =>
  cards.flatMap((card) => {
    const spot = spotOf(card);

    return spot ? [{ card, spot }] : [];
  });

export const placeThreads = (place: DiffPlace, { sent, agent }: DirectoryComments) => ({
  sent: placed(sent, ({ comment }: SentCard) => commentSpot(place, comment)),
  agent: placed(agent, ({ comment }: AgentCard) => agentSpot(place, comment)),
});
