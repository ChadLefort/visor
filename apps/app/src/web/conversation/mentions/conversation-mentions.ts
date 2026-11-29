import type { HandOff } from '@visor/shared/hand-offs';
import type { StageAgentProgress } from '@visor/shared/stage-agents';
import { createContext, use } from 'react';

export const ConversationMentions = createContext<
  { ticketKey: string; handOffs: HandOff[]; agents: StageAgentProgress[] } | undefined
>(undefined);

export const useConversationMentions = () => use(ConversationMentions);
