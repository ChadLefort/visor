import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { conversationPath } from '../backend/actions';
import type { ConversationActions } from '../backend/actions';
import { SeatEditor } from '../council/SeatEditor';
import type { CouncilDraft } from '../council/useCouncil';
import { Reader } from '../facts/Reader';
import { ChecksPicker } from '../links/ChecksPicker';
import { AgentPickers } from '../palette/AgentPickers';
import { PartEditor } from '../runs/PartEditor';
import { RunPickers } from '../runs/RunPickers';
import type { SplitDraft } from '../runs/useSplit';
import { useChat } from '../screen/store';
import { UsagePanel } from '../usage/UsagePanel';
import { useRun } from './useRun';

type OverlaysProps = {
  snapshot: ConversationSnapshot;
  actions: ConversationActions;
  split: SplitDraft;
  council: CouncilDraft;
};

export const Overlays = ({ snapshot, actions, split, council }: OverlaysProps) => {
  const run = useRun();
  const overlay = useChat((state) => state.overlay);
  const catalog = `${conversationPath(snapshot.ticket.key)}/models`;

  if (overlay === 'usage') return <UsagePanel snapshot={snapshot} />;

  if (overlay === 'read') return <Reader snapshot={snapshot} />;

  if (overlay === 'checks') return <ChecksPicker />;

  if (overlay === 'part') return <PartEditor split={split} catalog={catalog} />;

  if (overlay === 'seat') return <SeatEditor council={council} catalog={catalog} />;

  return (
    <>
      <RunPickers snapshot={snapshot} actions={actions} />
      <AgentPickers
        current={snapshot.agent}
        catalog={catalog}
        onChoose={(chosen) => run(() => actions.settings(chosen))}
      />
    </>
  );
};
