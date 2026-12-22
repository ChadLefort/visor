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
import { useChat } from '../screen/store';
import type { ConversationView } from './conversation-view';
import { dockHolds } from './dock-holds';
import type { DockKind } from './dock-holds';
import { useQueueList } from './useQueueList';

const DOCK_KINDS: readonly DockKind[] = [
  'split',
  'runs',
  'councilCard',
  'landing',
  'council',
  'agents',
  'queue',
  'attached',
];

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

  const holds = dockHolds(
    snapshot,
    useChat((state) => state.attached[key]),
  );

  const lists: Record<DockKind, DockList | undefined> = {
    split: useSplitList(split, width),
    runs: useRunList(snapshot, actions, width),
    councilCard: useCouncilCard(council, actions),
    landing: useLandingList({ run, agents, branch, actions }),
    council: useCouncilPanel({ run, agents, colorOf: council.colorOf, actions }),
    agents: useAgentList(view.agents, width),
    queue: useQueueList(key, snapshot.pending, actions, width),
    attached: useAttachedList(key),
  };

  return DOCK_KINDS.flatMap((kind) => (holds[kind] && lists[kind]) || []);
};
