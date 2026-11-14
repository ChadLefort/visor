import * as z from 'zod/mini';

import { ticketNoticeId } from './notices';
import { needsOwnerDecision, type TicketState } from './types';
import { isIsoInstant } from './wire';

export type ConversationSnooze = {
  until: string;
  attention?: string;
  blockedResults: number;
};

const KeySchema = z.string().check(z.minLength(1), z.maxLength(300));

/** Until a time; `seconds: null` wakes it now. */
export const SnoozeRequestSchema = z.union([
  z.object({
    key: KeySchema,
    until: z.string().check(z.refine(isIsoInstant)),
    seconds: z.optional(z.never()),
  }),
  z.object({
    key: KeySchema,
    seconds: z.null(),
    until: z.optional(z.never()),
  }),
]);

export type SnoozeRequest = z.infer<typeof SnoozeRequestSchema>;

/** A snooze request that ends after `now`, or nothing. */
export const parseSnoozeRequest = (value: unknown, now = Date.now()): SnoozeRequest | undefined => {
  const parsed = SnoozeRequestSchema.safeParse(value);

  if (!parsed.success) return;

  if (parsed.data.until !== undefined && Date.parse(parsed.data.until) <= now) return;

  return parsed.data;
};

const attention = (ticket: TicketState) => {
  if (!needsOwnerDecision(ticket)) return;

  return ticketNoticeId(ticket);
};

const blockedResults = (ticket: TicketState) =>
  ticket.results.filter((result) => result.outcome === 'blocked').length;

export const conversationSnooze = (
  ticket: TicketState,
  seconds: number,
  now: number,
): ConversationSnooze => {
  const current = attention(ticket);

  return {
    until: new Date(now + seconds * 1000).toISOString(),
    ...(current ? { attention: current } : {}),
    blockedResults: blockedResults(ticket),
  };
};

export const activeSnooze = (
  ticket: TicketState,
  snooze: ConversationSnooze | undefined,
  now: number,
) => {
  if (!snooze || Date.parse(snooze.until) <= now) return false;

  const current = attention(ticket);

  return (
    (!current || current === snooze.attention) && blockedResults(ticket) <= snooze.blockedResults
  );
};
