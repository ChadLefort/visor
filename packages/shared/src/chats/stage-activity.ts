import { hasStages, stageNameOf } from './ticket';
import type { Ticket } from './ticket';

export type ChatTrouble = { title: string; message?: string; advice?: string; signIn?: true };

export const FAILURE_ADVICE = {
  again: 'Send a message to try again.',
  signIn: 'Sign in again under Settings, Providers, then send a message.',
} as const;

export const showsStageActivity = (ticket: Ticket) =>
  ['approval', 'waiting', 'blocked'].includes(ticket.status) && hasStages(ticket);

export const failureOf = ({ failure }: Pick<Ticket, 'failure'>): ChatTrouble | undefined =>
  failure && {
    title: "Visor's last response failed",
    message: failure.message,
    advice: failure.signIn ? FAILURE_ADVICE.signIn : FAILURE_ADVICE.again,
    signIn: failure.signIn,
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
