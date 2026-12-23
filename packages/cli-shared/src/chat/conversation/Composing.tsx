import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { apiPath } from '@visor/shared/api/api-paths';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { worksInVm } from '@visor/shared/chats/ticket';
import { conversationDirectory } from '@visor/shared/code/file-mentions';

import type { ConversationActions } from '../backend/actions';
import { Composer } from '../composer/Composer';
import type { ChatLayout } from '../screen/layout';
import { draftKeyOf, useChat, useChatStore } from '../screen/store';
import { SuggestedReplies } from '../suggestions/SuggestedReplies';
import { useMentionSources } from '../suggestions/useMentionSources';
import { useOffer } from '../suggestions/useOffer';
import { Asking } from './Asking';
import type { ConversationView } from './conversation-view';
import { stopAction } from './interrupt';
import { useAnswerDrafts } from './useAnswerDrafts';
import { useSend } from './useSend';
import { useStatusParts } from './useStatusParts';

type ComposingProps = {
  snapshot: ConversationSnapshot;
  view: ConversationView;
  agent?: StageAgentProgress;
  actions: ConversationActions;
  layout: ChatLayout;
  ask?: string;
  stop?: () => void;
  leave: () => void;
};

const placeholder = (running: boolean, agent?: StageAgentProgress, ask = 'Reply to Visor...') => {
  if (agent) {
    return agent.status === 'running' ? 'Steer this subagent...' : 'Resume this subagent...';
  }

  return running ? 'Steer or follow up...' : ask;
};

type WhatToSayOptions = Pick<ComposingProps, 'snapshot' | 'agent' | 'actions' | 'view'>;

const useWhatToSay = ({ snapshot, agent, actions, view }: WhatToSayOptions) => {
  const { key } = snapshot.ticket;
  const draftKey = draftKeyOf({ key, agent: agent?.id });
  const draft = useChat((state) => state.drafts[draftKey] ?? '');
  const commented = useChat((state) => Boolean(state.attached[key]?.comments.length));

  const offer = useOffer(snapshot, actions, draft);

  const mentions = useMentionSources({
    place: { chat: key, agents: view.agents, inVm: worksInVm(snapshot.ticket) },
    models: apiPath('chatModels', { key }),
    wanted: !agent && draft.includes('@'),
  });

  return {
    draftKey,
    draft,
    mentions,
    blank: commented && !agent,
    offer: agent || view.source.running ? undefined : offer,
  };
};

const useMoves = (agent?: StageAgentProgress, stop?: () => void) => {
  const store = useChatStore();
  const { closeAgent } = store.getState();
  const onUp = () => store.getState().focus('transcript');

  return agent ? { onLeave: closeAgent, onUp } : { onStop: stop, onLeave: onUp, onUp };
};

export const Composing = (props: ComposingProps) => {
  const { snapshot, view, agent, actions, layout, ask, stop, leave } = props;
  const { permission, ticket } = snapshot;
  const { running } = view.source;
  const { draftKey, draft, mentions, blank, offer } = useWhatToSay(props);

  const parts = useStatusParts({ snapshot, agent });
  const moves = useMoves(agent, stop);

  const { commands, send } = useSend({
    snapshot,
    agent,
    actions,
    stop: stopAction(view, actions),
    draftKey,
    tall: layout.tall,
    leave,
  });

  useAnswerDrafts(ticket.key, view.question?.id);

  if (!agent && (permission || view.question)) {
    const { question } = view;

    return (
      <Asking
        chat={ticket.key}
        {...{ permission, question, actions }}
        tall={layout.tall}
        onUp={moves.onUp}
      />
    );
  }

  return (
    <>
      {offer && <SuggestedReplies offer={offer} chosen={draft} onSend={send} />}
      <Composer
        draftKey={draftKey}
        placeholder={placeholder(running, agent, ask)}
        parts={parts}
        sources={
          agent ? { commands } : { commands, mentions, folder: conversationDirectory(ticket) }
        }
        offer={offer}
        takesFiles={!agent}
        blank={blank}
        width={layout.columnWidth}
        tall={layout.tall}
        onSend={send}
        {...moves}
      />
    </>
  );
};
