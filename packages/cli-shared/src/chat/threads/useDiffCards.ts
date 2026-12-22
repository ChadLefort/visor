import type { Ticket } from '@visor/shared/chats/ticket';
import type { CodeComment } from '@visor/shared/code/comments';
import { conversationDirectory } from '@visor/shared/code/file-mentions';
import { commentSpot, placeThreads } from '@visor/shared/comment-threads/place-threads';
import type { Spot } from '@visor/shared/comment-threads/place-threads';
import type { AgentCard, SentCard } from '@visor/shared/comment-threads/threads';

import { agentCard, sentCard, waitingCard } from './diff-cards';
import { useCardMoves } from './useCardMoves';
import { useThreads } from './useThreads';
import { useWaitingReplies } from './useWaitingReplies';

type DiffCardsOptions = {
  ticket: Ticket;
  scope: string;
  commit?: string;
  path: string;
  lines: readonly { old?: number; new?: number }[];
  waiting: readonly CodeComment[];
  reading: boolean;
};

export const useDiffCards = ({
  ticket,
  scope,
  commit,
  path,
  lines,
  waiting,
  reading,
}: DiffCardsOptions) => {
  const threads = useThreads(conversationDirectory(ticket));
  const moves = useCardMoves(ticket);
  const repliesTo = useWaitingReplies(ticket);

  const place = {
    scope,
    commit,
    shows: (file: string, side: 'old' | 'new', line: number) =>
      file === path && lines.some((each) => each[side] === line),
  };

  const indexOf = ({ side, line }: Spot) => lines.findIndex((each) => each[side] === line);

  const ofSent = (card: SentCard) => sentCard(card, moves.sent(card), repliesTo(card.comment.id));

  const ofAgent = (card: AgentCard) =>
    agentCard(card, moves.agent(card), repliesTo(card.comment.id));

  const { sent, agent } = placeThreads(place, threads);

  const placed = [
    ...sent.map(({ card, spot }) => ({ ...ofSent(card), at: indexOf(spot) })),
    ...agent.map(({ card, spot }) => ({ ...ofAgent(card), at: indexOf(spot) })),
    ...waiting.flatMap((comment) => {
      const spot = commentSpot(place, comment);

      return spot ? [{ ...waitingCard(comment, moves.waiting(comment)), at: indexOf(spot) }] : [];
    }),
  ].toSorted((one, two) => one.at - two.at);

  const shown = new Set(placed.map(({ id }) => id));

  const isLeftOut = ({ comment, thread }: SentCard | AgentCard) =>
    comment.path === path && !thread.resolved && !shown.has(comment.id);

  const leftOut =
    commit || reading
      ? []
      : [
          ...threads.sent.filter((card) => !card.comment.commit && isLeftOut(card)).map(ofSent),
          ...threads.agent.filter(isLeftOut).map(ofAgent),
        ];

  return { placed, leftOut };
};
