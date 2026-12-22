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
  const store = useChatStore();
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
  const { commands, send } = useSend({ snapshot, agent, actions, draftKey, leave });
  const offer = agent || running ? undefined : offeredReplies(snapshot, draft);
  const up = () => store.getState().focus('transcript');

  if (!agent && (permission || view.question)) {
    const { question } = view;

    return (
      <Asking
        {...{ permission, question, actions }}
        drafting={draft.trim() !== ''}
        tall={layout.tall}
        onUp={up}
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
        width={layout.columnWidth}
        tall={layout.tall}
        onSend={send}
        onEscape={() => {
          if (agent) store.getState().closeAgent();
          else stop?.();
        }}
        onUp={up}
      />
    </>
  );
};
