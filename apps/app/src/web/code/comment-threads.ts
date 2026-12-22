import { useSentComments } from '@visor/editor/comments/snippets';
import { CommentChangeSchema } from '@visor/shared/chats/conversation';
import { applyCommentChange, directoryComments } from '@visor/shared/comment-threads/threads';
import type { DirectoryComments as DirectoryCommentsList } from '@visor/shared/comment-threads/threads';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { FC, ReactNode } from 'react';
import * as z from 'zod/mini';

import { useDashboard } from '~/web/data/dashboard';
import { usePendingChanges } from '~/web/shared/useOptimisticChanges';

export const AgentCommentChangeSchema = z.extend(CommentChangeSchema, {
  key: z.string(),
  label: z.string(),
  at: z.string(),
});

export type AgentCommentChange = z.infer<typeof AgentCommentChangeSchema>;

const AGENT_COMMENT_CHANGES = ['agent-comment'];

/** Each conversation's comment changes wait on each other, and on nothing else. */
export const agentCommentChanges = (key: string) => [...AGENT_COMMENT_CHANGES, key];

// Changes still on their way show over what the dashboard last said, so its stream can't undo them.
export const useDirectoryComments = (directory: string | undefined) => {
  const pending = usePendingChanges(AGENT_COMMENT_CHANGES, AgentCommentChangeSchema);

  const conversations = conversationsOf(useDashboard().data).map((conversation) =>
    pending.reduce(applyCommentChange, conversation),
  );

  return directoryComments(conversations, directory, useSentComments(directory));
};

export const DirectoryComments: FC<{
  folder: string;
  children: (comments: DirectoryCommentsList) => ReactNode;
}> = ({ folder: directory, children }) => children(useDirectoryComments(directory));
