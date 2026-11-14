import { commentIdsIn } from '@visor/shared/code/comment-ids';
import { type CommentChange, CommentChangeSchema } from '@visor/shared/conversation';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';

import type { StoredItem } from './documents';

// Everything here rides in each snapshot of the dashboard, so all of it stays small.
export const MAX_AGENT_COMMENTS = 30;
const MAX_REPLIES = 60;
const MAX_RESOLVED = 100;
const MAX_COMMENT_IDS = 200;

/** Notes the comments a message carried, so the agent can resolve those and no others. */
export const noteSentComments = (item: StoredItem, content: string) => {
  const ids = commentIdsIn(content);

  if (ids.length)
    item.commentIds = [...new Set([...(item.commentIds ?? []), ...ids])].slice(-MAX_COMMENT_IDS);
};

const isAgents = (item: StoredItem, id: string) =>
  Boolean(item.agentComments?.some((comment) => comment.id === id));

/** Comments sent to this conversation, or left in it: another's ids mean nothing here. */
const requireKnown = (item: StoredItem, id: string) => {
  if (!item.commentIds?.includes(id) && !isAgents(item, id))
    throw new Error(`There's no comment ${id} in this conversation.`);
};

/** Marks a comment dealt with. The same id again only updates its reason, if it gives one. */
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

/** Leaves a comment, once per id since a tool call can run again after a restart. */
export const addAgentComment = (item: StoredItem, comment: NewComment) => {
  if (isAgents(item, comment.id)) return;

  const comments = item.agentComments ?? [];

  if (comments.length >= MAX_AGENT_COMMENTS)
    throw new Error(
      `This conversation already has ${MAX_AGENT_COMMENTS} comments, which is the limit. Say the rest in your reply.`,
    );

  item.agentComments = [...comments, comment];
};

type NewReply = { id: string; to: string; text: string; at: string };

/** Adds to a comment's thread, once per id for the same reason. */
export const addCommentReply = (item: StoredItem, reply: NewReply) => {
  requireKnown(item, reply.to);

  const replies = item.commentReplies ?? [];

  if (replies.some(({ id }) => id === reply.id)) return;

  if (replies.length >= MAX_REPLIES)
    throw new Error(
      `This conversation already has ${MAX_REPLIES} replies to comments, which is the limit. Say the rest in your reply.`,
    );

  item.commentReplies = [...replies, reply];
};

const forget = (item: StoredItem, id: string) => {
  if (item.agentComments)
    item.agentComments = item.agentComments.filter((comment) => comment.id !== id);

  if (item.resolvedComments)
    item.resolvedComments = item.resolvedComments.filter((entry) => entry.id !== id);

  if (item.commentReplies)
    item.commentReplies = item.commentReplies.filter((reply) => reply.to !== id);
};

/** The owner marks one of the agent's comments resolved, or dismisses it, which makes room. */
export const changeAgentComment = (item: StoredItem, change: CommentChange, at: string) => {
  if (!isAgents(item, change.id)) throw new WorkflowControlError('stale', 'That comment is gone.');

  if (change.action === 'dismiss') forget(item, change.id);
  else resolveComment(item, change.id, undefined, at);
};

export const parseCommentChange = (input: unknown) =>
  parseRequest(CommentChangeSchema, input, 'Resolve or dismiss a comment by its id.');
