import * as z from 'zod/mini';

import { MAX_MESSAGE_LENGTH } from './messages';
import { AgentSettingsSchema } from './types';

export const CRON_ID = /^cron-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const MAX_CRON_TIMES = 12;

/** Shorter intervals would mostly burn model usage. */
export const MIN_INTERVAL_MINUTES = 5;

/** How long a script gets when its cron doesn't set its own limit, and for run_script. */
export const SCRIPT_TIMEOUT_MINUTES = 5;

/** How a cron's runs can continue an earlier chat; unset starts a new chat each run. */
export const CRON_REUSE = ['today', 'unresolved'] as const;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_TIME = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d$/;
const SCRIPT = /^[\w-][\w.-]{0,199}$/;

const unique = (values: readonly unknown[]) => new Set(values).size === values.length;

const TimesSchema = z
  .array(z.string().check(z.regex(TIME), z.describe('HH:MM')))
  .check(z.minLength(1), z.maxLength(MAX_CRON_TIMES), z.refine(unique));

const DaysSchema = z
  .array(z.int().check(z.gte(0), z.lte(6)))
  .check(z.minLength(1), z.refine(unique), z.describe('Days of the week, 0 for Sunday.'));

// Rejects dates like Feb 30 that the pattern lets through.
const realDate = (value: string) => {
  const date = new Date(`${value}:00Z`);

  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
};

const intervalInRange = ({ every, unit }: { every: number; unit: 'minutes' | 'hours' }) =>
  unit === 'minutes'
    ? every >= MIN_INTERVAL_MINUTES && every <= 24 * 60
    : every >= 1 && every <= 24 * 7;

/** Days count from Sunday, like `Date.getDay()`. */
export const CronScheduleSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('once'),
    at: z.string().check(z.regex(DATE_TIME), z.refine(realDate), z.describe('YYYY-MM-DDTHH:MM')),
  }),
  z.object({ kind: z.literal('weekly'), days: DaysSchema, times: TimesSchema }),
  z.object({
    kind: z.literal('monthly'),
    day: z.int().check(z.gte(1), z.lte(31)),
    times: TimesSchema,
  }),
  z
    .object({
      kind: z.literal('interval'),
      every: z
        .int()
        .check(z.gte(1), z.describe(`At least ${MIN_INTERVAL_MINUTES} minutes or 1 hour.`)),
      unit: z.enum(['minutes', 'hours']),
    })
    .check(z.refine(intervalInRange)),
]);

export type CronSchedule = z.infer<typeof CronScheduleSchema>;

const validTimeZone = (value: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });

    return true;
  } catch {
    return false;
  }
};

export const TimeZoneSchema = z
  .string()
  .check(z.minLength(1), z.maxLength(100), z.refine(validTimeZone));

const ContextReferencesSchema = z
  .array(z.string().check(z.minLength(1), z.maxLength(200), z.regex(/^[^\s\p{Cc}]+$/u)))
  .check(z.maxLength(20), z.refine(unique));

export const CronContextSchema = z.strictObject({
  todoIds: z.optional(ContextReferencesSchema),
  eventIds: z.optional(ContextReferencesSchema),
  conversationKeys: z.optional(ContextReferencesSchema),
});

export type CronContext = z.infer<typeof CronContextSchema>;

const CRON_FIELDS = {
  name: z.string().check(z.maxLength(100), z.trim(), z.minLength(1)),
  prompt: z.string().check(z.maxLength(MAX_MESSAGE_LENGTH), z.trim(), z.minLength(1)),
  schedule: CronScheduleSchema,
  /** The IANA zone the schedule's wall-clock times are in. */
  timeZone: TimeZoneSchema,
  /** The project each run's chat works in; without one it's a general chat. */
  project: z.optional(z.string().check(z.startsWith('/'), z.maxLength(4096))),
  /** Post each run's reply to Discord, in the home channel unless `discordDm` is set. */
  discord: z.optional(z.boolean()),
  /** Send it to the owner's Discord DMs instead. */
  discordDm: z.optional(z.boolean()),
  /** A script from the scripts folder that runs first; its output goes before the prompt. */
  script: z.optional(z.string().check(z.regex(SCRIPT))),
  /** Whole minutes for a cron's script; unset keeps `SCRIPT_TIMEOUT_MINUTES`. */
  scriptTimeoutMinutes: z.optional(z.int().check(z.gte(1), z.lte(60))),
  /** The model each run's chat starts on; unset uses Pi's default. */
  model: z.optional(AgentSettingsSchema),
  fast: z.optional(z.boolean()),
  /**
   * Each run's chat works in the sandbox, which hides Visor's secrets from its commands and file
   * tools: for crons that read email, the web or anything else someone else wrote. Only the owner
   * turns it off; an agent's cron tools keep it, and a sandboxed chat's crons get it too.
   */
  sandboxed: z.optional(z.boolean()),
  context: z.optional(CronContextSchema),
  /** Leave each run's chat in the sidebar once it finishes, instead of archiving a clean run. */
  keepFinishedRuns: z.optional(z.boolean()),
  /**
   * Where each run goes instead of a new chat: `today` continues the cron's chat for the day, and
   * `unresolved` its latest chat while that's still open, from any day, until it archives.
   */
  reuseChat: z.optional(z.enum(CRON_REUSE)),
  enabled: z.boolean(),
};

const revisionError = 'Provide the current cron revision.';

/** A new cron, as the editor and the cron tool send it. */
export const CronInputSchema = z.strictObject(CRON_FIELDS);

export type CronInput = z.infer<typeof CronInputSchema>;

/** An edit sends the whole cron, with the revision it was made from. */
export const CronEditSchema = z.strictObject({
  ...CRON_FIELDS,
  revision: z.int({ error: revisionError }).check(z.gte(0, { error: revisionError })),
});

export type CronEdit = z.infer<typeof CronEditSchema>;

export const CronEnabledSchema = z.object({
  enabled: z.boolean({ error: 'Say whether the cron is on.' }),
});

export type CronEnabled = z.infer<typeof CronEnabledSchema>;

export const CronRunSchema = z.object({
  /** When the run was due, or when Run now started it. */
  at: z.string(),
  /**
   * `skipped` when sources are unavailable, a script prints nothing, a scheduled run overlaps, or
   * automatic runs are paused or over the day's spend cap.
   */
  status: z.enum(['started', 'skipped', 'missed', 'failed']),
  /** The chat this run started, or the one it continued: today's, or one open until resolved. */
  chat: z.optional(z.string()),
  error: z.optional(z.string()),
  manual: z.optional(z.boolean()),
});

export type CronRun = z.infer<typeof CronRunSchema>;

export const CronSchema = z.object({
  ...CRON_FIELDS,
  id: z.string(),
  revision: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
  nextRunAt: z.optional(z.string()),
  /** When it runs, in words, as `describeSchedule` writes it. */
  summary: z.string(),
  /** Newest first. */
  runs: z.array(CronRunSchema),
});

export type Cron = z.infer<typeof CronSchema>;
