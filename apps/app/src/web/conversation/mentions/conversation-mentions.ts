import type { HandOff } from '@visor/shared/hand-offs';
import type { StageAgentProgress } from '@visor/shared/stage-agents';
import { createContext, use } from 'react';

/** What an open conversation's mentions read: its subagents, and the messages it handed off. */
export const ConversationMentions = createContext<
  { ticketKey: string; handOffs: HandOff[]; agents: StageAgentProgress[] } | undefined
>(undefined);

export const useConversationMentions = () => use(ConversationMentions);
