import type { TicketStage } from '../chats/ticket';
import type { Message } from '../chats/transcript';
import { stageContext } from './conversation-messages';

type ConversationTurn = {
  index: number;
  kind: 'user' | 'stage';
  lead: string;
  text: string;
};

export const conversationTurns = (
  messages: readonly Message[],
  stages: readonly TicketStage[] = [],
) =>
  messages.flatMap((message, index): ConversationTurn[] => {
    const context = stageContext(message, stages);

    if (context) {
      const lead = `Workflow · ${context.stage}: `;

      return [{ index, kind: 'stage', lead, text: context.ticket }];
    }

    if (message.role !== 'user' || message.source || message.reportOnly) return [];

    return [{ index, kind: 'user', lead: 'User: ', text: message.text }];
  });

export const turnPreview = (text: string) => {
  const line = text.replaceAll(/\s+/g, ' ').trim();

  return line.length > 100 ? `${line.slice(0, 100)}…` : line || 'Empty message';
};
