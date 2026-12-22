import { hasStages, stageNameOf } from './ticket';
import type { Ticket } from './ticket';

export type ChatTrouble = { title: string; message?: string; advice?: string };

export const showsStageActivity = (ticket: Ticket) =>
  ticket.status !== 'completed' && hasStages(ticket);

export const failureOf = ({ failure }: Pick<Ticket, 'failure'>): ChatTrouble | undefined =>
  failure && {
    title: "Visor's last response failed",
    message: failure.message,
    advice: 'Send a message to try again.',
  };

export const blockerOf = (ticket: Ticket): ChatTrouble | undefined =>
  ticket.status === 'blocked' && showsStageActivity(ticket)
    ? {
        title: `${stageNameOf(ticket, ticket.stage)} is blocked`,
        ...(ticket.blocker
          ? { message: ticket.blocker, advice: 'Reply below and Visor continues this stage.' }
          : {}),
      }
    : undefined;
