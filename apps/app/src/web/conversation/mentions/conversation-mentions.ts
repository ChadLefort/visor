import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { HandOff } from '@visor/shared/chats/hand-offs';
import { createContext, use } from 'react';

export const ConversationMentions = createContext<
  { ticketKey: string; handOffs: HandOff[]; agents: StageAgentProgress[] } | undefined
>(undefined);

export const useConversationMentions = () => use(ConversationMentions);
