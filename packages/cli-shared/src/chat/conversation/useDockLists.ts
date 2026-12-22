import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { useAgentList } from '../agents/useAgentList';
import { useAttachedList } from '../attached/useAttachedList';
import type { ConversationActions } from '../backend/actions';
import type { CouncilDraft } from '../council/useCouncil';
import { useCouncilCard } from '../council/useCouncilCard';
import { useCouncilPanel } from '../council/useCouncilPanel';
import { useLandingList } from '../council/useLandingList';
import type { DockList } from '../dock/dock-list';
import { useRunList } from '../runs/useRunList';
import type { SplitDraft } from '../runs/useSplit';
import { useSplitList } from '../runs/useSplitList';
import type { ConversationView } from './conversation-view';
import { useQueueList } from './useQueueList';

type DockListsOptions = {
  snapshot: ConversationSnapshot;
  view: ConversationView;
  actions: ConversationActions;
  split: SplitDraft;
  council: CouncilDraft;
  width: number;
};

export const useDockLists = ({
  snapshot,
  view,
  actions,
  split,
  council,
  width,
}: DockListsOptions) => {
  const { members: agents } = view;
  const run = snapshot.council?.runs.at(-1);
  const { key, branch } = snapshot.ticket;

  const lists: (DockList | undefined)[] = [
    useSplitList(split, width),
    useRunList(snapshot, actions, width),
    useCouncilCard(council, actions),
    useLandingList({ run, agents, branch, actions }),
    useCouncilPanel({ run, agents, colorOf: council.colorOf, actions }),
    useAgentList(view.agents, width),
    useQueueList(key, snapshot.pending, actions, width),
    useAttachedList(key),
  ];

  return lists.filter((list) => list !== undefined);
};
