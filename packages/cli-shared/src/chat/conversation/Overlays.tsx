import { useRun } from '@visor/cli-shared/hooks/useRun';
import { apiPath } from '@visor/shared/api/api-paths';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import type { ConversationActions } from '../backend/actions';
import { SeatEditor } from '../council/SeatEditor';
import type { CouncilDraft } from '../council/useCouncil';
import { GitPickers } from '../details/GitPickers';
import { Reader } from '../facts/Reader';
import { WorkspacePickers } from '../facts/WorkspacePickers';
import { ForkPanel } from '../fork/ForkPanel';
import type { Git } from '../git/useGit';
import { ChecksPicker } from '../links/ChecksPicker';
import { AgentPickers } from '../pickers/AgentPickers';
import { PartEditor } from '../runs/PartEditor';
import { RunPickers } from '../runs/RunPickers';
import type { SplitDraft } from '../runs/useSplit';
import { useChat } from '../screen/store';
import { ContextPanel } from '../usage/ContextPanel';
import { UsagePanel } from '../usage/UsagePanel';

type OverlaysProps = {
  snapshot: ConversationSnapshot;
  actions: ConversationActions;
  split: SplitDraft;
  council: CouncilDraft;
  git: Git;
};

export const Overlays = ({ snapshot, actions, split, council, git }: OverlaysProps) => {
  const run = useRun();
  const overlay = useChat((state) => state.overlay);
  const { key, summary } = snapshot.ticket;
  const catalog = apiPath('chatModels', { key });

  if (overlay === 'context') return <ContextPanel snapshot={snapshot} />;

  if (overlay === 'usage') return <UsagePanel snapshot={snapshot} />;

  if (overlay === 'read') return <Reader snapshot={snapshot} />;

  if (overlay === 'checks') return <ChecksPicker />;

  if (overlay === 'fork') return <ForkPanel chat={key} name={summary} />;

  if (overlay === 'part') return <PartEditor split={split} catalog={catalog} />;

  if (overlay === 'seat') return <SeatEditor council={council} catalog={catalog} />;

  return (
    <>
      <GitPickers chat={key} git={git} />
      <WorkspacePickers ticket={snapshot.ticket} actions={actions} />
      <RunPickers snapshot={snapshot} actions={actions} />
      <AgentPickers
        current={snapshot.agent}
        catalog={catalog}
        onChoose={(chosen) => run(() => actions.settings(chosen))}
      />
    </>
  );
};
