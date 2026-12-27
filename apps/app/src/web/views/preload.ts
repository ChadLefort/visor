import { noop } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { preloadable } from '@visor/ui/preloadable';

import { snapshotOptions } from '~/web/data/snapshots';
import { availableModelCatalogOptions, chatAgentOptions } from '~/web/runs/model/queries';

import { Conversation, EvidencePanel } from './run-views';

export const ActiveRun = preloadable(() =>
  import('~/web/runs/ActiveRun').then((module) => module.ActiveRun),
);

export const NewChat = preloadable(() =>
  import('~/web/chats/NewChat').then((module) => module.NewChat),
);

export const preloadRun = async () => {
  await Promise.all([ActiveRun.preload(), Conversation.preload(), EvidencePanel.preload()]);
};

export const preloadNewChat = async () => {
  await NewChat.preload();
};

type RouteLoad = { context: { queryClient: QueryClient } };

export const preloadNewChatRoute = ({ context }: RouteLoad) => {
  void context.queryClient.query(availableModelCatalogOptions).catch(noop);
  void context.queryClient.query(chatAgentOptions()).catch(noop);

  return preloadNewChat();
};

type ItemLoad = RouteLoad & { params: { key: string } };

export const preloadItem = ({ context, params }: ItemLoad) => {
  void context.queryClient.query(snapshotOptions(params.key)).catch(noop);

  return preloadRun();
};

export const preloadViews = async () => {
  await Promise.all([preloadRun(), preloadNewChat()]);
};
