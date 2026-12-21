import * as z from 'zod/mini';

import { MAX_MESSAGE_LENGTH } from '../chats/messages';
import { AgentSettingsSchema } from '../models/model-options';
import { ClockTimeSchema } from '../time/clock-time';

export const CRON_ID = /^cron-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export const EVERY_DAY = DAY_NAMES.map((_, day) => day);

export const MAX_CRON_NAME = 100;

export const MAX_CRON_TIMES = 12;

export const MAX_MONTH_DAY = 31;

/** Shorter intervals would mostly burn model usage. */
export const MIN_INTERVAL_MINUTES = 5;

export const MAX_INTERVAL_MINUTES = 24 * 60;

export const MAX_INTERVAL_HOURS = 24 * 7;

export const SCRIPT_TIMEOUT_MINUTES = 5;

export const MAX_SCRIPT_TIMEOUT_MINUTES = 60;

export const CRON_REUSE = ['today', 'unresolved'] as const;

const DATE_TIME = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d$/;
const SCRIPT = /^[\w-][\w.-]{0,199}$/;

const unique = (values: readonly unknown[]) => new Set(values).size === values.length;

const TimesSchema = z
  .array(ClockTimeSchema.check(z.describe('HH:MM')))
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
    ? every >= MIN_INTERVAL_MINUTES && every <= MAX_INTERVAL_MINUTES
    : every >= 1 && every <= MAX_INTERVAL_HOURS;

export const CronScheduleSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('once'),
    at: z.string().check(z.regex(DATE_TIME), z.refine(realDate), z.describe('YYYY-MM-DDTHH:MM')),
  }),
  z.object({ kind: z.literal('weekly'), days: DaysSchema, times: TimesSchema }),
  z.object({
    kind: z.literal('monthly'),
    day: z.int().check(z.gte(1), z.lte(MAX_MONTH_DAY)),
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

export const CRON_SCHEDULE_PROBLEMS = {
  at: 'Pick a date and time.',
  days: 'Pick at least one day.',
  times: 'Add a time.',
  day: `Pick a day from 1 to ${MAX_MONTH_DAY}.`,
  minutes: `Run it every ${MIN_INTERVAL_MINUTES} minutes to ${MAX_INTERVAL_MINUTES / 60} hours.`,
  hours: `Run it every 1 to ${MAX_INTERVAL_HOURS} hours.`,
} as const;

type CronScheduleProblem = keyof typeof CRON_SCHEDULE_PROBLEMS;

export const cronScheduleProblem = (schedule: CronSchedule): CronScheduleProblem | undefined => {
  const checked = CronScheduleSchema.safeParse(schedule);

  if (checked.success) return undefined;

  if (schedule.kind === 'interval') return schedule.unit;

  if (schedule.kind === 'once') return 'at';

  const [field] = checked.error.issues[0]?.path ?? [];

  return field === 'days' || field === 'day' ? field : 'times';
};

export const CRON_DRAFT_DEFAULTS = {
  kind: 'weekly',
  days: [1, 2, 3, 4, 5],
  time: '09:00',
  day: 1,
  every: 30,
  unit: 'minutes',
} as const;

const validTimeZones = new Set<string>();

const validTimeZone = (value: string) => {
  if (validTimeZones.has(value)) return true;

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    validTimeZones.add(value);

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
  name: z.string().check(z.maxLength(MAX_CRON_NAME), z.trim(), z.minLength(1)),
  prompt: z.string().check(z.maxLength(MAX_MESSAGE_LENGTH), z.trim(), z.minLength(1)),
  schedule: CronScheduleSchema,
  timeZone: TimeZoneSchema,
  project: z.optional(z.string().check(z.startsWith('/'), z.maxLength(4096))),
  discord: z.optional(z.boolean()),
  discordDm: z.optional(z.boolean()),
  script: z.optional(z.string().check(z.regex(SCRIPT))),
  scriptTimeoutMinutes: z.optional(z.int().check(z.gte(1), z.lte(MAX_SCRIPT_TIMEOUT_MINUTES))),
  model: z.optional(AgentSettingsSchema),
  fast: z.optional(z.boolean()),
  /**
   * Each run's chat works in the sandbox, which hides Visor's secrets from its commands and file
   * tools: for crons that read email, the web or anything else someone else wrote. Only the owner
   * turns it off; an agent's cron tools keep it, and a sandboxed chat's crons get it too.
   */
  sandboxed: z.optional(z.boolean()),
  vm: z.optional(z.string().check(z.startsWith('/'), z.maxLength(4096))),
  context: z.optional(CronContextSchema),
  keepFinishedRuns: z.optional(z.boolean()),
  /**
   * Where each run goes instead of a new chat: `today` continues the cron's chat for the day, and
   * `unresolved` its latest chat while that's still open, from any day, until it archives.
   */
  reuseChat: z.optional(z.enum(CRON_REUSE)),
  enabled: z.boolean(),
};

export const CRON_DISCORD_TARGETS = {
  off: {},
  channel: { discord: true },
  dm: { discord: true, discordDm: true },
} as const;

export type CronDiscordTarget = keyof typeof CRON_DISCORD_TARGETS;

export const discordTarget = ({
  discord,
  discordDm,
}: {
  discord?: boolean;
  discordDm?: boolean;
}): CronDiscordTarget => {
  if (!discord) return 'off';

  return discordDm ? 'dm' : 'channel';
};

const revisionError = 'Provide the current cron revision.';

export const CronInputSchema = z.strictObject(CRON_FIELDS);

export type CronInput = z.infer<typeof CronInputSchema>;

export const CronEditSchema = z.strictObject({
  ...CRON_FIELDS,
  revision: z.int({ error: revisionError }).check(z.gte(0, { error: revisionError })),
});

export type CronEdit = z.infer<typeof CronEditSchema>;

export const CronPreviewSchema = z.strictObject({
  schedule: CronScheduleSchema,
  timeZone: TimeZoneSchema,
});

export type CronPreview = z.infer<typeof CronPreviewSchema>;

export const CronEnabledSchema = z.object({
  enabled: z.boolean({ error: 'Say whether the cron is on.' }),
});

export type CronEnabled = z.infer<typeof CronEnabledSchema>;

const CronRunSchema = z.object({
  at: z.string(),
  /**
   * `skipped` when sources are unavailable, a script prints nothing, a scheduled run overlaps, or
   * automatic runs are paused or over the day's spend cap.
   */
  status: z.enum(['started', 'skipped', 'missed', 'failed']),
  chat: z.optional(z.string()),
  error: z.optional(z.string()),
  manual: z.optional(z.boolean()),
});

export type CronRun = z.infer<typeof CronRunSchema>;

export const CRON_RUN_LABELS: Record<CronRun['status'], string> = {
  started: 'Started',
  skipped: 'Nothing to send',
  missed: 'Missed',
  failed: 'Failed',
};

/** A skip with a reason, like paused automatic runs, isn't a script with nothing to say. */
export const SKIPPED_WITH_REASON = 'Skipped';

export const cronRunLabel = ({ status, error }: CronRun) =>
  status === 'skipped' && error ? SKIPPED_WITH_REASON : CRON_RUN_LABELS[status];

// oxlint-disable-next-line visor/comments -- skip error meaning comes from the cron runner
// A skip with a reason lost its linked todo or event; one without just had a script with nothing to say.
export const cronRunFailed = ({ status, error }: CronRun) =>
  status === 'failed' || status === 'missed' || (status === 'skipped' && Boolean(error));

export const CronSchema = z.object({
  ...CRON_FIELDS,
  id: z.string(),
  revision: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
  nextRunAt: z.optional(z.string()),
  summary: z.string(),
  runs: z.array(CronRunSchema),
});

export type Cron = z.infer<typeof CronSchema>;
