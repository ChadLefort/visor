import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { conversationDirectory } from '@visor/shared/code/file-mentions';
import { suggestedReplies } from '@visor/shared/composer/suggested-replies';

import { conversationPath } from '../backend/actions';
import type { ConversationActions } from '../backend/actions';
import { Composer } from '../composer/Composer';
import { draftKeyOf, useChat, useChatStore } from '../screen/store';
import { SuggestedReplies } from '../suggestions/SuggestedReplies';
import { useMentionSources } from '../suggestions/useMentionSources';
import type { ChatLayout } from '../window/layout';
import { Asking } from './Asking';
import type { ConversationView } from './conversation-view';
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

const offeredReplies = ({ messages, ticket }: ConversationSnapshot, draft: string) => {
  const offer = suggestedReplies(messages, ticket.dismissedReplies);

  return offer && (!draft.trim() || offer.replies.includes(draft)) ? offer : undefined;
};

const useMoves = (agent?: StageAgentProgress, stop?: () => void) => {
  const store = useChatStore();
  const { closeAgent } = store.getState();
  const onUp = () => store.getState().focus('transcript');

  return agent ? { onLeave: closeAgent, onUp } : { onStop: stop, onLeave: onUp, onUp };
};

export const Composing = ({
  snapshot,
  view,
  agent,
  actions,
  layout,
  ask,
  stop,
  leave,
}: ComposingProps) => {
  const { permission, ticket } = snapshot;
  const { running } = view.source;
  const draftKey = draftKeyOf({ key: ticket.key, agent: agent?.id });
  const draft = useChat((state) => state.drafts[draftKey] ?? '');

  const mentions = useMentionSources({
    place: { chat: ticket.key, agents: view.agents },
    models: `${conversationPath(ticket.key)}/models`,
    wanted: !agent && draft.includes('@'),
  });

  const parts = useStatusParts({ snapshot, agent });

  const { commands, send } = useSend({
    snapshot,
    agent,
    actions,
    draftKey,
    tall: layout.tall,
    leave,
  });

  const offer = agent || running ? undefined : offeredReplies(snapshot, draft);
  const moves = useMoves(agent, stop);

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
      {offer && (
        <SuggestedReplies
          question={offer.question}
          replies={offer.replies}
          chosen={draft}
          onSend={send}
        />
      )}
      <Composer
        draftKey={draftKey}
        placeholder={placeholder(running, agent, ask)}
        parts={parts}
        sources={
          agent ? { commands } : { commands, mentions, folder: conversationDirectory(ticket) }
        }
        replies={offer?.replies}
        takesImages={!agent}
        width={layout.columnWidth}
        tall={layout.tall}
        onSend={send}
        {...moves}
      />
    </>
  );
};
