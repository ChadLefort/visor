import { openQuestion } from '@visor/shared/agents/ask-question';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import {
  conversationMessages,
  withEmptyTurnNotice,
  withLiveShells,
} from '@visor/shared/transcript/conversation-messages';

import type { TranscriptSource } from '../transcript/transcript-rows';

export const conversationView = (snapshot: ConversationSnapshot) => {
  const { ticket, partial, partialThinking, responseActivity, tools } = snapshot;
  const running = ticket.status === 'running';
  const settled = !running && !partial && !responseActivity && !ticket.failure;

  const messages = withEmptyTurnNotice(
    conversationMessages(withLiveShells(snapshot.messages, snapshot.shells)),
    settled,
  );

  const source: TranscriptSource = {
    messages,
    tools,
    partial,
    partialThinking,
    running,
    stages: ticket.stages,
    runs: snapshot.split?.runs,
  };

  return {
    source,
    question: openQuestion(messages),
    waiting: partial || partialThinking || tools.length ? undefined : responseActivity,
    agents: (snapshot.agents ?? []).filter((agent) => !agent.council),
  };
};

export type ConversationView = ReturnType<typeof conversationView>;
