import * as z from 'zod/mini';

import { TimeZoneSchema } from './crons';
import { AgentSettingsSchema } from './types';
import { withError } from './wire';

/**
 * Entries in MEMORY.md and USER.md are separated by a blank line, so each reads as its own
 * paragraph.
 */
const BETWEEN_ENTRIES = /\n\s*\n/;

export const entriesOf = (text: string) =>
  text
    .split(BETWEEN_ENTRIES)
    .map((entry) => entry.trim())
    .filter(Boolean);

// A blank line inside an entry would split it, so its lines close up instead.
export const joinEntries = (entries: string[]) =>
  entries.map((entry) => entry.trim().replace(/\n\s*\n/g, '\n')).join('\n\n');

/** The persona and the two memory files, as the Bot pages edit them. */
export const MemoryFilesSchema = z.strictObject({
  soul: z.string(),
  memory: z.string(),
  user: z.string(),
});

export type MemoryFiles = z.infer<typeof MemoryFilesSchema>;

export const MemorySettingsSchema = z.object({
  ...MemoryFilesSchema.shape,
  folder: z.string(),
  limits: z.object({ soul: z.number(), memory: z.number(), user: z.number() }),
});

export type MemorySettings = z.infer<typeof MemorySettingsSchema>;

/** A save names only the files the owner edited, so it never writes over newer entries in the rest. */
export const MemoryChangeSchema = z
  .partial(MemoryFilesSchema)
  .check(z.refine((change) => Object.keys(change).length > 0));

/** The bot's own memories, which chats without a project read. */
export const BOT_MEMORIES = ['user', 'memory'] as const;

export type BotMemory = (typeof BOT_MEMORIES)[number];

/** The memory every project's conversations read. */
export const ALL_PROJECTS_MEMORY = 'projects';

/**
 * A memory by id: `user` and `memory` are the bot's, `projects` is the one every project reads, and
 * a project's own is named by its folder.
 */
export const MemoryIdSchema = z.string().check(z.minLength(1), z.maxLength(4096));

export const isProjectMemory = (id: string) => id.startsWith('/');

/**
 * What a review made of an entry: it still holds, the project or the owner's instructions
 * contradict it, something else already says it, or nothing could settle it.
 */
export const MEMORY_VERDICTS = ['current', 'outdated', 'repeated', 'unknown'] as const;

export type MemoryVerdict = (typeof MEMORY_VERDICTS)[number];

/** The verdicts the owner is asked to act on. */
export const isFlaggedVerdict = (verdict: MemoryVerdict | undefined) =>
  verdict === 'outdated' || verdict === 'repeated';

export const MAX_MEMORY_ENTRY = 1000;

export const MAX_VERDICT_REASON = 300;

const MemoryEntrySchema = z.object({
  text: z.string(),
  verdict: z.optional(z.enum(MEMORY_VERDICTS)),
  /** Why, in a sentence. Shown to the owner only, never put in a prompt. */
  reason: z.optional(z.string()),
  checkedAt: z.optional(z.string()),
  /** The owner kept it after a review flagged it, so reviews pass over it until its text changes. */
  kept: z.optional(z.literal(true)),
});

export type MemoryEntry = z.infer<typeof MemoryEntrySchema>;

/** A flagged entry the owner hasn't kept. */
export const isFlagged = (entry: Pick<MemoryEntry, 'verdict' | 'kept'>) =>
  !entry.kept && isFlaggedVerdict(entry.verdict);

const MemorySummarySchema = z.object({
  id: MemoryIdSchema,
  kind: z.enum(['bot', 'projects', 'project']),
  name: z.string(),
  /** Its file on disk. */
  file: z.string(),
  limit: z.number(),
  enabled: z.boolean(),
  entries: z.array(MemoryEntrySchema),
});

export type MemorySummary = z.infer<typeof MemorySummarySchema>;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const unique = (values: readonly unknown[]) => new Set(values).size === values.length;

const REVIEW_FIELDS = {
  enabled: z.boolean(),
  /** When it runs, as wall-clock `HH:MM` in the settings' time zone. */
  time: z.string().check(z.regex(TIME, 'Give the time as HH:MM.')),
  /** The days it runs, counted from Sunday like `Date.getDay()`; left out for every day. */
  days: z.optional(z.array(z.int().check(z.gte(0), z.lte(6))).check(z.refine(unique))),
  timeZone: TimeZoneSchema,
};

export const MemoryReviewSettingsSchema = z.object({
  ...REVIEW_FIELDS,
  /** The model that checks the entries; unset uses the default model. */
  model: z.optional(AgentSettingsSchema),
});

export type MemoryReviewSettings = z.infer<typeof MemoryReviewSettingsSchema>;

/** What Settings saves: a `null` model is the default model. */
export const MemoryReviewInputSchema = z.object({
  ...REVIEW_FIELDS,
  model: z.optional(
    z.nullable(withError(AgentSettingsSchema, 'Choose a model and a thinking level.')),
  ),
});

export type MemoryReviewInput = z.infer<typeof MemoryReviewInputSchema>;

export const defaultMemoryReview = (timeZone: string): MemoryReviewSettings => ({
  enabled: false,
  time: '03:00',
  timeZone,
});

/**
 * What a review did: `reviewed` at least one memory, `skipped` because automatic runs are held or
 * nothing changed, or `failed`.
 */
const MemoryReviewRunSchema = z.object({
  at: z.string(),
  outcome: z.enum(['reviewed', 'skipped', 'failed']),
  /** Entries it got a verdict for. */
  checked: z.number(),
  flagged: z.number(),
  /** The chat that checked each memory, while it's still kept. */
  chats: z.optional(z.array(z.object({ memory: MemoryIdSchema, chat: z.string() }))),
  error: z.optional(z.string()),
});

export type MemoryReviewRun = z.infer<typeof MemoryReviewRunSchema>;

const MemoryReviewViewSchema = z.object({
  settings: MemoryReviewSettingsSchema,
  nextAt: z.optional(z.string()),
  /** A review is checking entries now. */
  running: z.boolean(),
  /** Newest first. */
  runs: z.array(MemoryReviewRunSchema),
});

export type MemoryReviewView = z.infer<typeof MemoryReviewViewSchema>;

/** Everything Settings, Memory shows: the switch, each memory with its entries, and the review. */
export const MemoryOverviewSchema = z.object({
  enabled: z.boolean(),
  folder: z.string(),
  memories: z.array(MemorySummarySchema),
  review: MemoryReviewViewSchema,
});

export type MemoryOverview = z.infer<typeof MemoryOverviewSchema>;

/** Switches one memory, or memory as a whole when no id is named. */
export const MemorySwitchSchema = z.strictObject({
  id: z.optional(MemoryIdSchema),
  enabled: z.boolean(),
});

export type MemorySwitch = z.infer<typeof MemorySwitchSchema>;

/**
 * One change to a memory's entries: `entry` is the one to change, as it reads now, and `text` what
 * it becomes. Without `entry` the text is added, and without `text` the entry is removed. Naming
 * one entry leaves alone any that Visor saved since the page was read.
 */
export const MemoryEntryChangeSchema = z
  .strictObject({
    id: MemoryIdSchema,
    entry: z.optional(z.string().check(z.minLength(1))),
    text: z.optional(z.string().check(z.minLength(1), z.maxLength(MAX_MEMORY_ENTRY))),
  })
  .check(z.refine(({ entry, text }) => entry !== undefined || text !== undefined));

export type MemoryEntryChange = z.infer<typeof MemoryEntryChangeSchema>;

/** Keeps a flagged entry as it is. */
export const MemoryKeepSchema = z.strictObject({ id: MemoryIdSchema, entry: z.string() });

export type MemoryKeep = z.infer<typeof MemoryKeepSchema>;
