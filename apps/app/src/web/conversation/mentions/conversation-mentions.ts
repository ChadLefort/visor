import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { HandOff } from '@visor/shared/chats/hand-offs';
import { createContext, use } from 'react';

type MentionedIn = {
  ticketKey: string;
  handOffs: HandOff[];
  agents: StageAgentProgress[];
  vm: string | undefined;
};

export const ConversationMentions = createContext<MentionedIn | undefined>(undefined);

export const useConversationMentions = () => use(ConversationMentions);
