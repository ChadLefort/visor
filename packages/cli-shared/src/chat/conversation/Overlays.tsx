import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { conversationPath } from '../backend/actions';
import type { ConversationActions } from '../backend/actions';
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
};

export const Overlays = ({ snapshot, actions, split }: OverlaysProps) => {
  const run = useRun();
  const overlay = useChat((state) => state.overlay);
  const catalog = `${conversationPath(snapshot.ticket.key)}/models`;

  if (overlay === 'usage') return <UsagePanel snapshot={snapshot} />;

  if (overlay === 'part') return <PartEditor split={split} catalog={catalog} />;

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
