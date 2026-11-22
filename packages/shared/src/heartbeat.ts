import * as z from 'zod/mini';

import { TimeZoneSchema } from './crons';
import { AgentSettingsSchema } from './types';
import { withError } from './wire';

/** Where the heartbeat's messages go. Discord first; others plug in beside it. */
const HEARTBEAT_CHANNELS = ['discord'] as const;

/**
 * What the heartbeat watches between checks. `feedback` hands review comments and failing checks on
 * a linked pull request to its conversation, which fixes them for the owner to review.
 */
export const HEARTBEAT_SOURCES = ['tickets', 'pulls', 'feedback', 'calendar'] as const;

export type HeartbeatSource = (typeof HEARTBEAT_SOURCES)[number];

export const HEARTBEAT_SOURCE_LABELS: Record<HeartbeatSource, string> = {
  tickets: 'Tickets',
  pulls: 'Pull requests',
  feedback: 'Fix PR feedback',
  calendar: 'Calendar',
};

export const HEARTBEAT_EVERY = [15, 30, 60] as const;

export const HEARTBEAT_QUIET = [60, 120, 180, 240] as const;

/** How often a new heartbeat checks, and how long it stays quiet after a message, in minutes. */
export const HEARTBEAT_DEFAULTS = { every: 30, quiet: 120 } as const;

export const MAX_HEARTBEAT_WINDOWS = 6;

export const MAX_HEARTBEAT_INSTRUCTIONS = 4000;

const DEFAULT_HEARTBEAT_INSTRUCTIONS = `Message me about:
- Tickets that are blocked, waiting on me, or ready for my approval
- My pull requests with failing checks, requested changes, or conflicts
- Reviews someone asked me for
- Meetings that are about to start

Stay quiet about things that need nothing from me.`;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const unique = (values: readonly unknown[]) => new Set(values).size === values.length;

/** A stretch of the day it may message in, as wall-clock `HH:MM` in the settings' time zone. */
export const HeartbeatWindowSchema = z
  .object({ start: z.string().check(z.regex(TIME)), end: z.string().check(z.regex(TIME)) })
  .check(z.refine(({ start, end }) => start < end));

export type HeartbeatWindow = z.infer<typeof HeartbeatWindowSchema>;

const HEARTBEAT_FIELDS = {
  enabled: z.boolean(),
  channel: z.enum(HEARTBEAT_CHANNELS),
  fast: z.boolean(),
  /** No hours means it never checks, like switching it off. */
  windows: z.array(HeartbeatWindowSchema).check(z.maxLength(MAX_HEARTBEAT_WINDOWS)),
  /** The days it checks, counted from Sunday like `Date.getDay()`; left out for every day. */
  days: z.optional(z.array(z.int().check(z.gte(0), z.lte(6))).check(z.refine(unique))),
  timeZone: TimeZoneSchema,
  /** How often it checks, while inside a window. */
  everyMinutes: z.literal(HEARTBEAT_EVERY),
  /** It sends at most one message this often, unless something can't wait. */
  quietMinutes: z.literal(HEARTBEAT_QUIET),
  sources: z.array(z.enum(HEARTBEAT_SOURCES)),
  /** The owner's notes on what's worth a message, its HEARTBEAT.md. */
  instructions: z.string().check(z.maxLength(MAX_HEARTBEAT_INSTRUCTIONS)),
};

export const HeartbeatSettingsSchema = z.object({
  ...HEARTBEAT_FIELDS,
  /** The model that decides what's worth saying; unset uses Pi's default. */
  model: z.optional(AgentSettingsSchema),
});

export type HeartbeatSettings = z.infer<typeof HeartbeatSettingsSchema>;

/** What Settings saves: only the settings' own fields are kept, and a `null` model is Pi's default. */
export const HeartbeatInputSchema = z.object({
  model: z.optional(
    z.nullable(withError(AgentSettingsSchema, 'Choose a model and a thinking level.')),
  ),
  ...HEARTBEAT_FIELDS,
});

export type HeartbeatInput = z.infer<typeof HeartbeatInputSchema>;

/**
 * What a check did: `sent` a message, decided to stay `quiet`, found `nothing` new, `held` news
 * for later to keep messages apart, `failed`, or was `skipped`.
 */
export const HeartbeatOutcomeSchema = z.enum([
  'sent',
  'quiet',
  'nothing',
  'held',
  'failed',
  'skipped',
]);

export const HEARTBEAT_OUTCOME_LABELS: Record<z.infer<typeof HeartbeatOutcomeSchema>, string> = {
  sent: 'Sent a message',
  quiet: 'Stayed quiet',
  nothing: 'Nothing new',
  held: 'Holding for later',
  failed: 'Failed',
  skipped: 'Skipped',
};

export const HeartbeatBeatSchema = z.object({
  at: z.string(),
  outcome: HeartbeatOutcomeSchema,
  /** What it noticed, in a few words each. */
  noticed: z.optional(z.array(z.string())),
  chat: z.optional(z.string()),
  error: z.optional(z.string()),
});

export type HeartbeatBeat = z.infer<typeof HeartbeatBeatSchema>;

export const HeartbeatViewSchema = z.object({
  settings: HeartbeatSettingsSchema,
  revision: z.number(),
  nextAt: z.optional(z.string()),
  /** Newest first. */
  beats: z.array(HeartbeatBeatSchema),
  /** Today's heartbeat chat, once a check has started one. */
  today: z.optional(z.string()),
});

export type HeartbeatView = z.infer<typeof HeartbeatViewSchema>;

export const defaultHeartbeat = (timeZone: string): HeartbeatSettings => ({
  enabled: false,
  channel: 'discord',
  fast: false,
  windows: [
    { start: '09:00', end: '11:00' },
    { start: '13:00', end: '21:00' },
  ],
  timeZone,
  everyMinutes: HEARTBEAT_DEFAULTS.every,
  quietMinutes: HEARTBEAT_DEFAULTS.quiet,
  sources: [...HEARTBEAT_SOURCES],
  instructions: DEFAULT_HEARTBEAT_INSTRUCTIONS,
});
