import { CommentChangeSchema } from '@visor/shared/chats/conversation';
import type { CommentChange } from '@visor/shared/chats/conversation';
import { commentIdsIn } from '@visor/shared/code/comment-ids';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';

import type { StoredItem } from './documents';

export const MAX_AGENT_COMMENTS = 30;
const MAX_REPLIES = 60;
const MAX_RESOLVED = 100;
const MAX_COMMENT_IDS = 200;

export const noteSentComments = (item: StoredItem, content: string) => {
  const ids = commentIdsIn(content);

  if (ids.length) {
    item.commentIds = [...new Set([...(item.commentIds ?? []), ...ids])].slice(-MAX_COMMENT_IDS);
  }
};

const isAgents = (item: StoredItem, id: string) =>
  Boolean(item.agentComments?.some((comment) => comment.id === id));

const requireKnown = (item: StoredItem, id: string) => {
  if (!item.commentIds?.includes(id) && !isAgents(item, id)) {
    throw new Error(`There's no comment ${id} in this conversation.`);
  }
};

export const resolveComment = (
  item: StoredItem,
  id: string,
  reason: string | undefined,
  at: string,
) => {
  requireKnown(item, id);

  const resolved = item.resolvedComments?.find((entry) => entry.id === id);

  if (resolved) {
    if (reason) resolved.reason = reason;

    return 'already';
  }

  item.resolvedComments = [
    ...(item.resolvedComments ?? []),
    { id, ...(reason ? { reason } : {}), at },
  ].slice(-MAX_RESOLVED);

  return 'resolved';
};

type NewComment = {
  id: string;
  path: string;
  line: number;
  endLine: number;
  text: string;
  at: string;
};

export const addAgentComment = (item: StoredItem, comment: NewComment) => {
  if (isAgents(item, comment.id)) return;

  const comments = item.agentComments ?? [];

  if (comments.length >= MAX_AGENT_COMMENTS) {
    throw new Error(
      `This conversation already has ${MAX_AGENT_COMMENTS} comments, which is the limit. Say the rest in your reply.`,
    );
  }

  item.agentComments = [...comments, comment];
};

type NewReply = { id: string; to: string; text: string; at: string };

export const addCommentReply = (item: StoredItem, reply: NewReply) => {
  requireKnown(item, reply.to);

  const replies = item.commentReplies ?? [];

  if (replies.some(({ id }) => id === reply.id)) return;

  if (replies.length >= MAX_REPLIES) {
    throw new Error(
      `This conversation already has ${MAX_REPLIES} replies to comments, which is the limit. Say the rest in your reply.`,
    );
  }

  item.commentReplies = [...replies, reply];
};

const forget = (item: StoredItem, id: string) => {
  if (item.agentComments) {
    item.agentComments = item.agentComments.filter((comment) => comment.id !== id);
  }

  if (item.resolvedComments) {
    item.resolvedComments = item.resolvedComments.filter((entry) => entry.id !== id);
  }

  if (item.commentReplies) {
    item.commentReplies = item.commentReplies.filter((reply) => reply.to !== id);
  }
};

export const changeAgentComment = (item: StoredItem, change: CommentChange, at: string) => {
  if (!isAgents(item, change.id)) throw new WorkflowControlError('stale', 'That comment is gone.');

  if (change.action === 'dismiss') forget(item, change.id);
  else resolveComment(item, change.id, undefined, at);
};

export const parseCommentChange = (input: unknown) =>
  parseRequest(CommentChangeSchema, input, 'Resolve or dismiss a comment by its id.');
