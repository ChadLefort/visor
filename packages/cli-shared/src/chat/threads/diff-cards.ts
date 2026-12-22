import type { CodeComment } from '@visor/shared/code/comments';
import { commentChipLabel, snippetLocation } from '@visor/shared/code/review';
import { resolvedStatus, sentStatus } from '@visor/shared/comment-threads/threads';
import type { AgentCard, SentCard, ThreadReply } from '@visor/shared/comment-threads/threads';

import type { Move } from '../keys/moves';

export type DiffCard = {
  id: string;
  at?: number;
  by: ThreadReply['by'];
  label: string;
  status?: string;
  text: string;
  resolved: boolean;
  replies: readonly ThreadReply[];
  moves: readonly Move[];
};

export const waitingCard = (comment: CodeComment, moves: readonly Move[]): DiffCard => ({
  id: comment.id,
  by: 'owner',
  label: commentChipLabel(comment),
  status: 'Goes with your next message',
  text: comment.note ?? '',
  resolved: false,
  replies: [],
  moves,
});

export const sentCard = (card: SentCard, moves: readonly Move[]): DiffCard => ({
  id: card.comment.id,
  by: 'owner',
  label: commentChipLabel(card.comment),
  status: sentStatus(card),
  text: card.comment.note ?? '',
  resolved: Boolean(card.thread.resolved),
  replies: card.thread.replies,
  moves,
});

export const agentCard = ({ comment, thread }: AgentCard, moves: readonly Move[]): DiffCard => ({
  id: comment.id,
  by: 'agent',
  label: snippetLocation(comment),
  status: resolvedStatus(thread),
  text: comment.text,
  resolved: Boolean(thread.resolved),
  replies: thread.replies,
  moves,
});
