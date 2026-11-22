import * as z from 'zod/mini';

import { ticketNoticeId } from './notices';
import { needsOwnerDecision, type TicketState } from './types';
import { isIsoInstant } from './wire';

/** The snoozes a conversation's menu offers: hours from now, or the morning of the next workday or Monday. */
export const SNOOZE_PRESETS = [
  { id: 'hour', label: 'In 1 hour', hours: 1 },
  { id: 'four-hours', label: 'In 4 hours', hours: 4 },
  { id: 'workday', label: 'Next workday', next: 'workday' },
  { id: 'week', label: 'Next week', next: 'monday' },
] as const;

export type SnoozePreset = (typeof SNOOZE_PRESETS)[number]['id'];

/** The local hour a snooze to another day wakes at. */
export const SNOOZE_MORNING_HOUR = 9;

/** When a preset snooze ends, from `now` in local time. */
export const snoozeTime = (option: SnoozePreset, now = new Date()) => {
  const preset = SNOOZE_PRESETS.find(({ id }) => id === option);

  if (preset && 'hours' in preset) return new Date(now.getTime() + preset.hours * 3600_000);

  const date = new Date(now);

  date.setHours(SNOOZE_MORNING_HOUR, 0, 0, 0);

  if (option === 'week') {
    date.setDate(date.getDate() + ((8 - date.getDay()) % 7 || 7));

    return date;
  }

  do {
    date.setDate(date.getDate() + 1);
  } while (date.getDay() === 0 || date.getDay() === 6);

  return date;
};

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
