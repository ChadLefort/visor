import * as z from 'zod/mini';

import { cronRunFailed } from '../crons/crons';
import type { CronRun } from '../crons/crons';
import type { HeartbeatBeat } from '../crons/heartbeat';

export const BOT_MARK_STATES = ['done', 'quiet', 'held', 'missed', 'failed', 'planned'] as const;

export type BotMarkState = (typeof BOT_MARK_STATES)[number];

export const BOT_MARK_LABELS: Record<BotMarkState, string> = {
  done: 'Ran or messaged you',
  quiet: 'Stayed quiet',
  held: 'Holding for later',
  missed: 'Missed',
  failed: 'Failed',
  planned: 'Still to come',
};

export const BEAT_MARKS = {
  sent: 'done',
  quiet: 'quiet',
  nothing: 'quiet',
  held: 'held',
  failed: 'failed',
  skipped: 'missed',
} as const satisfies Record<HeartbeatBeat['outcome'], BotMarkState>;

export const cronRunMark = (run: CronRun): BotMarkState => {
  if (run.status === 'started') return 'done';

  if (!cronRunFailed(run)) return 'quiet';

  return run.status === 'missed' ? 'missed' : 'failed';
};

export const BOT_SLOT_MINUTES = 30;

const BotMarkSchema = z.object({
  at: z.string(),
  state: z.enum(BOT_MARK_STATES),
  count: z.int(),
});

export type BotMark = z.infer<typeof BotMarkSchema>;

const BotDaySchema = z.object({
  start: z.string(),
  end: z.string(),
  rows: z.array(z.object({ id: z.string(), name: z.string(), marks: z.array(BotMarkSchema) })),
});

export type BotDay = z.infer<typeof BotDaySchema>;

export const BOT_KINDS = ['heartbeat', 'cron', 'discord', 'voice'] as const;

const BotKindSchema = z.enum(BOT_KINDS);

export type BotKind = z.infer<typeof BotKindSchema>;

const BotEventSchema = z.object({
  id: z.string(),
  kind: BotKindSchema,
  title: z.string(),
  detail: z.optional(z.string()),
  at: z.string(),
  failed: z.boolean(),
  chat: z.optional(z.string()),
});

export type BotEvent = z.infer<typeof BotEventSchema>;

export const BotOverviewSchema = z.object({
  watch: z.string(),
  canCheck: z.boolean(),
  day: BotDaySchema,
  did: z.array(BotEventSchema),
  next: z.array(
    z.object({ id: z.string(), kind: BotKindSchema, title: z.string(), at: z.string() }),
  ),
});

export type BotOverview = z.infer<typeof BotOverviewSchema>;

export const HEARTBEAT_ROW = 'heartbeat';
