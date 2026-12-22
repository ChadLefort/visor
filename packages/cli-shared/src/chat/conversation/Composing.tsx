import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { suggestedReplies } from '@visor/shared/composer/suggested-replies';

import { conversationPath } from '../backend/actions';
import type { ConversationActions } from '../backend/actions';
import { Composer } from '../composer/Composer';
import { useChat, useChatStore } from '../screen/store';
import { SuggestedReplies } from '../suggestions/SuggestedReplies';
import { useMentions } from '../suggestions/useMentions';
import type { ChatLayout } from '../window/layout';
import { Asking } from './Asking';
import type { ConversationView } from './conversation-view';
import { useRun } from './useRun';
import { useSend } from './useSend';
import { useStatusParts } from './useStatusParts';

type ComposingProps = {
  snapshot: ConversationSnapshot;
  view: ConversationView;
  agent?: StageAgentProgress;
  actions: ConversationActions;
  layout: ChatLayout;
  leave: () => void;
};

const placeholder = (running: boolean, agent?: StageAgentProgress) => {
  if (agent) {
    return agent.status === 'running' ? 'Steer this subagent...' : 'Resume this subagent...';
  }

  return running ? 'Steer or follow up...' : 'Reply to Visor...';
};

const offeredReplies = ({ messages, ticket }: ConversationSnapshot, draft: string) => {
  const offer = suggestedReplies(messages, ticket.dismissedReplies);

  return offer && (!draft.trim() || offer.replies.includes(draft)) ? offer : undefined;
};

export const Composing = ({ snapshot, view, agent, actions, layout, leave }: ComposingProps) => {
  const store = useChatStore();
  const run = useRun();
  const { permission, ticket } = snapshot;
  const { running } = view.source;
  const draftKey = agent ? `${ticket.key}/${agent.id}` : ticket.key;
  const draft = useChat((state) => state.drafts[draftKey] ?? '');
  const mentions = useMentions(`${conversationPath(ticket.key)}/agent-definitions`, view.agents);
  const parts = useStatusParts({ snapshot, agent });
  const { commands, send } = useSend({ snapshot, agent, actions, draftKey, leave });
  const offer = agent || running ? undefined : offeredReplies(snapshot, draft);
  const up = () => store.getState().focus('transcript');

  if (!agent && (permission || view.question)) {
    const { question } = view;

    return <Asking {...{ permission, question, actions, tall: layout.tall, onUp: up }} />;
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
        placeholder={placeholder(running, agent)}
        parts={parts}
        sources={{ commands, mentions: agent ? [] : mentions }}
        replies={offer?.replies}
        width={layout.columnWidth}
        tall={layout.tall}
        onSend={send}
        onEscape={() => {
          if (agent) store.getState().closeAgent();
          else if (running) run(actions.stop);
        }}
        onUp={up}
      />
    </>
  );
};
