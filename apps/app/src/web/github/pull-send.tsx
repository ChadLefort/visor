import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import { snippetMessage } from '@visor/editor/comments/snippets';
import type { CodeComment } from '@visor/shared/code/comments';
import type { Dashboard } from '@visor/shared/dashboard';
import type { GithubPull } from '@visor/shared/github';
import { toast } from '@visor/ui/toast';
import { useState } from 'react';

import { postToConversation } from '@/web/code/ask-agent';
import { SendTarget } from '@/web/code/ConversationPicker';
import { useDashboard } from '@/web/data/dashboard';
import type { DiffSendNow } from '@/web/diff/DiffBrowser';
import { chatProjects, useLinkedConversations } from '@/web/panels/LinkedItems';
import { NEW_SIDE_CHAT, openSideChat, startSideChat } from '@/web/side-chats/side-chat';

type Pull = Pick<GithubPull, 'repository' | 'url'>;

// What's written first, which names a new chat, then where it is.
const pullComment = (url: string, comment: CodeComment) =>
  [
    comment.note?.trim(),
    `On ${url}${comment.oldSide ? ', before the change' : ''}:`,
    snippetMessage(comment),
  ]
    .filter(Boolean)
    .join('\n\n');

/** A new chat about the pull request starts in the project with its repository, when there's one. */
export const pullFolder = (dashboard: Dashboard | undefined, { repository, url }: Pull) => {
  const [project, ...others] = chatProjects(dashboard, { kind: 'pull', url, repository });

  return project && !others.length ? { folder: project.path } : {};
};

/**
 * Sends a comment on the pull request's diff to a conversation linked to it, or starts a side chat
 * with it, instead of keeping it for the GitHub review. Either opens beside the diff.
 */
export const sendPullComment = async (
  client: QueryClient,
  dashboard: Dashboard | undefined,
  { repository, url }: Pull,
  to: string,
  comment: CodeComment,
) => {
  const content = pullComment(url, comment);

  if (to !== NEW_SIDE_CHAT) {
    await postToConversation(client, to, content);
    openSideChat(to);

    return;
  }

  await startSideChat(client, {
    content,
    images: [],
    mode: 'folder',
    ...pullFolder(dashboard, { repository, url }),
    links: { pullRequest: url },
  });
};

/** Send now on the pull request's diff: to a linked conversation, or a new side chat. */
export const usePullSendNow = (pull: Pull) => {
  const client = useQueryClient();
  const dashboard = useDashboard().data;
  // An archived chat on the pull request takes the comment too, which brings it back.
  const conversations = useLinkedConversations(dashboard, { kind: 'pull', ...pull });
  const [chosen, setChosen] = useState<string>();

  const target =
    chosen === NEW_SIDE_CHAT
      ? undefined
      : (conversations.find(({ key }) => key === chosen) ?? conversations[0]);

  const to = target?.key ?? NEW_SIDE_CHAT;

  const send = useMutation({
    retry: false,
    mutationFn: (comment: CodeComment) => sendPullComment(client, dashboard, pull, to, comment),
    // No Try again: a comment that went would go twice.
    onError: (error) => toast.error("Couldn't send the comment", { error }),
  });

  const sendNow: DiffSendNow = {
    target: <SendTarget conversations={conversations} chosen={to} onChoose={setChosen} />,
    send: (comment) => send.mutate(comment),
  };

  return { sendNow };
};
