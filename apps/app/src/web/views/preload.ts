import type { QueryClient } from '@tanstack/react-query';
import { preloadable } from '@visor/ui/preloadable';

import { snapshotOptions } from '@/web/data/snapshots';

// A conversation, its details and a new chat bring the composer's editor and the Markdown
// renderer, which the board, Code and the other panels never show. Each view's route brings what it
// needs before the workspace shows, and the rest follow once it has painted.
export const Conversation = preloadable(() =>
  import('@/web/conversation/Conversation').then((module) => module.Conversation),
);

export const EvidencePanel = preloadable(() =>
  import('@/web/runs/RunDetails').then((module) => module.EvidencePanel),
);

export const NewChat = preloadable(() =>
  import('@/web/chats/NewChat').then((module) => module.NewChat),
);

export const preloadRun = async () => {
  await Promise.all([Conversation.preload(), EvidencePanel.preload()]);
};

export const preloadNewChat = async () => {
  await NewChat.preload();
};

type ItemLoad = { context: { queryClient: QueryClient }; params: { key: string } };

/**
 * A chat's or ticket's route: its conversation's code, and its read, start with the route, before
 * the workspace mounts it, and on a link's hover.
 */
export const preloadItem = ({ context, params }: ItemLoad) => {
  void context.queryClient.prefetchQuery(snapshotOptions(params.key));

  return preloadRun();
};

/** Loads every view the workspace shows itself, so opening one later never waits. */
export const preloadViews = async () => {
  await Promise.all([preloadRun(), preloadNewChat()]);
};
