import type { Move } from '@visor/cli-shared/navigation/moves';
import type { CodeComment } from '@visor/shared/code/comments';
import { commentChipLabel, snippetLocation } from '@visor/shared/code/review';
import { resolvedStatus, sentStatus } from '@visor/shared/comment-threads/threads';
import type { AgentCard, SentCard, ThreadReply } from '@visor/shared/comment-threads/threads';

export type ShownReply = Pick<ThreadReply, 'id' | 'by' | 'text'> & { status?: string };

export type DiffCard = {
  id: string;
  at?: number;
  by: ThreadReply['by'];
  label: string;
  status?: string;
  text: string;
  resolved: boolean;
  replies: readonly ShownReply[];
  moves: readonly Move[];
};

const GOES = 'Goes with your next message';

export const waitingReply = ({ id, note = '' }: CodeComment, elsewhere?: string): ShownReply => ({
  id,
  by: 'owner',
  text: note,
  status: elsewhere === undefined ? GOES : `Waits in ${elsewhere}`,
});

export const waitingCard = (comment: CodeComment, moves: readonly Move[]): DiffCard => ({
  id: comment.id,
  by: 'owner',
  label: commentChipLabel(comment),
  status: GOES,
  text: comment.note ?? '',
  resolved: false,
  replies: [],
  moves,
});

export const sentCard = (
  card: SentCard,
  moves: readonly Move[],
  waiting: readonly ShownReply[],
): DiffCard => ({
  id: card.comment.id,
  by: 'owner',
  label: commentChipLabel(card.comment),
  status: sentStatus(card),
  text: card.comment.note ?? '',
  resolved: Boolean(card.thread.resolved),
  replies: [...card.thread.replies, ...waiting],
  moves,
});

export const agentCard = (
  { comment, thread }: AgentCard,
  moves: readonly Move[],
  waiting: readonly ShownReply[],
): DiffCard => ({
  id: comment.id,
  by: 'agent',
  label: snippetLocation(comment),
  status: resolvedStatus(thread),
  text: comment.text,
  resolved: Boolean(thread.resolved),
  replies: [...thread.replies, ...waiting],
  moves,
});
