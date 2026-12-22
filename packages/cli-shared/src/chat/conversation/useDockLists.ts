import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { conversationDirectory } from '@visor/shared/code/file-mentions';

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
import { useReviewList } from '../threads/useReviewList';
import { useOpenThreads } from '../threads/useThreads';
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
  'review',
  'attached',
];

type DockListsOptions = {
  snapshot: ConversationSnapshot;
  view: ConversationView;
  actions: ConversationActions;
  split: SplitDraft;
  council: CouncilDraft;
  scope: string;
  width: number;
};

export const useDockLists = ({
  snapshot,
  view,
  actions,
  split,
  council,
  scope,
  width,
}: DockListsOptions) => {
  const { members: agents } = view;
  const run = snapshot.council?.runs.at(-1);
  const { key, branch } = snapshot.ticket;

  const holds = dockHolds(snapshot, {
    attached: useChat((state) => state.attached[key]),
    review: useOpenThreads(key, conversationDirectory(snapshot.ticket)),
  });

  const lists: Record<DockKind, DockList | undefined> = {
    split: useSplitList(split, width),
    runs: useRunList(snapshot, actions, width),
    councilCard: useCouncilCard(council, actions),
    landing: useLandingList({ run, agents, branch, actions }),
    council: useCouncilPanel({ run, agents, colorOf: council.colorOf, actions }),
    agents: useAgentList(view.agents, width),
    queue: useQueueList(key, snapshot.pending, actions, width),
    review: useReviewList(snapshot.ticket, scope),
    attached: useAttachedList(snapshot.ticket),
  };

  return DOCK_KINDS.flatMap((kind) => (holds[kind] && lists[kind]) || []);
};
