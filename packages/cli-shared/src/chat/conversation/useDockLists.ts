import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { useAgentList } from '../agents/useAgentList';
import type { ConversationActions } from '../backend/actions';
import type { DockList } from '../dock/dock-list';
import { useRunList } from '../runs/useRunList';
import type { SplitDraft } from '../runs/useSplit';
import { useSplitList } from '../runs/useSplitList';
import type { ConversationView } from './conversation-view';

type DockListsOptions = {
  snapshot: ConversationSnapshot;
  view: ConversationView;
  actions: ConversationActions;
  split: SplitDraft;
  width: number;
};

export const useDockLists = ({ snapshot, view, actions, split, width }: DockListsOptions) => {
  const lists: (DockList | undefined)[] = [
    useSplitList(split, width),
    useRunList(snapshot, actions, width),
    useAgentList(view.agents, width),
  ];

  return lists.filter((list) => list !== undefined);
};
