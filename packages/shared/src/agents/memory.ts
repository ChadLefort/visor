import * as z from 'zod/mini';

import { TimeZoneSchema } from '../crons/crons';
import { AgentSettingsSchema } from '../models/model-options';
import { ClockTimeSchema } from '../time/clock-time';
import { withError } from '../wire';

const BETWEEN_ENTRIES = /\n\s*\n/;

export const ENTRY_SEPARATOR = '\n\n';

export const entriesOf = (text: string) =>
  text
    .split(BETWEEN_ENTRIES)
    .map((entry) => entry.trim())
    .filter(Boolean);

// A blank line inside an entry would split it, so its lines close up instead.
export const joinEntries = (entries: string[]) =>
  entries.map((entry) => entry.trim().replaceAll(/\n\s*\n/g, '\n')).join(ENTRY_SEPARATOR);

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

export const ALL_PROJECTS_MEMORY = 'projects';

export const MemoryIdSchema = z.string().check(z.minLength(1), z.maxLength(4096));

export const isProjectMemory = (id: string) => id.startsWith('/');

export const MEMORY_VERDICTS = ['current', 'outdated', 'repeated', 'unknown'] as const;

export type MemoryVerdict = (typeof MEMORY_VERDICTS)[number];

export const isFlaggedVerdict = (verdict: MemoryVerdict | undefined) =>
  verdict === 'outdated' || verdict === 'repeated';

export const MAX_VERDICT_REASON = 300;

const wholeNumber = ({ min, max }: { min: number; max: number }) => {
  const range = `Use a whole number from ${min} to ${max}.`;

  return z.int(range).check(z.gte(min, range), z.lte(max, range));
};

export const MEMORY_ENTRY_DEFAULT = 1000;

export const MEMORY_ENTRY_RANGE = { min: 500, max: 8000, step: 25 } as const;

export const MemoryEntryLengthSchema = wholeNumber(MEMORY_ENTRY_RANGE);

export const MEMORY_BUDGET_DEFAULTS = {
  memory: 5000,
  user: 5000,
  project: 5000,
  soul: 8000,
} as const;

export type MemoryBudget = keyof typeof MEMORY_BUDGET_DEFAULTS;

// oxlint-disable-next-line visor/comments -- why the bounds are where they are
/**
 * A budget always fits one entry of the default length, and a full file stays near 5,000 tokens so
 * memory can't crowd the conversation. Each default sits on a step from the minimum.
 */
export const MEMORY_BUDGET_RANGE = { min: MEMORY_ENTRY_DEFAULT, max: 20_000, step: 100 } as const;

export const MemoryBudgetSchema = wholeNumber(MEMORY_BUDGET_RANGE);

export const MEMORY_BUDGET_SETTINGS = {
  memory: 'memoryBudget',
  user: 'userMemoryBudget',
  project: 'projectMemoryBudget',
  soul: 'soulBudget',
} as const satisfies Record<MemoryBudget, string>;

export const MEMORY_ENTRY_SETTING = 'memoryEntryLength';

export const MEMORY_SETTING_KEYS = [
  ...Object.values(MEMORY_BUDGET_SETTINGS),
  MEMORY_ENTRY_SETTING,
] as const;

type MemorySetting = (typeof MEMORY_SETTING_KEYS)[number];

type ProjectBudget = { path: string; memoryBudget?: number };

export type MemoryLimits = Record<MemoryBudget, number> & {
  entry: number;
  projects: Readonly<Record<string, number>>;
};

export const memoryLimits = (
  settings: Partial<Record<MemorySetting, number>>,
  projects: readonly ProjectBudget[] = [],
): MemoryLimits => ({
  memory: settings.memoryBudget ?? MEMORY_BUDGET_DEFAULTS.memory,
  user: settings.userMemoryBudget ?? MEMORY_BUDGET_DEFAULTS.user,
  project: settings.projectMemoryBudget ?? MEMORY_BUDGET_DEFAULTS.project,
  soul: settings.soulBudget ?? MEMORY_BUDGET_DEFAULTS.soul,
  entry: settings.memoryEntryLength ?? MEMORY_ENTRY_DEFAULT,
  projects: Object.fromEntries(
    projects.flatMap(({ path, memoryBudget }) =>
      memoryBudget === undefined ? [] : [[path, memoryBudget]],
    ),
  ),
});

export const MEMORY_NEARLY_FULL = 0.85;

export const fitsBudget = ({
  next,
  current,
  limit,
}: {
  next: number;
  current: number;
  limit: number;
}) => next <= limit || next <= current;

// oxlint-disable-next-line visor/comments -- about four characters per token is a common estimate for English with model tokenizers
/** Roughly what English text costs a model, for showing a budget in tokens. */
export const CHARACTERS_PER_TOKEN = 4;

export const aboutTokens = (characters: number) => Math.round(characters / CHARACTERS_PER_TOKEN);

const MemoryEntrySchema = z.object({
  text: z.string(),
  verdict: z.optional(z.enum(MEMORY_VERDICTS)),
  /** Why, in a sentence. Shown to the owner only, never put in a prompt. */
  reason: z.optional(z.string()),
  checkedAt: z.optional(z.string()),
  /** The owner kept it after a review flagged it, so reviews pass over it until its text changes. */
  kept: z.optional(z.literal(true)),
  flagged: z.boolean(),
});

export type MemoryEntry = z.infer<typeof MemoryEntrySchema>;

export const MemorySummarySchema = z.object({
  id: MemoryIdSchema,
  kind: z.enum(['bot', 'projects', 'project']),
  name: z.string(),
  file: z.string(),
  limit: z.number(),
  enabled: z.boolean(),
  entries: z.array(MemoryEntrySchema),
});

export type MemorySummary = z.infer<typeof MemorySummarySchema>;

// oxlint-disable-next-line visor/comments -- the web and iPhone app show this copy
/** What Settings, Memory says, on the web and in the iPhone app. */
export const MEMORY_WORDS = {
  intro:
    'Short notes Visor keeps between conversations, so a new one starts with what earlier ones learned.',
  about:
    'Off, no conversation reads or saves memory and nothing is reviewed. The files stay on disk, and Persona still loads.',
  reviewTitle: 'Review on a schedule',
  reviewAbout:
    "Checks each entry against its project's code, your instructions and the other entries, and flags what looks outdated. It never edits or removes an entry.",
  empty: 'Nothing saved yet. Visor adds entries as it learns, and you can add your own.',
  groups: [
    { id: 'bot', title: 'Bot, read by chats without a project', kinds: ['bot'] },
    {
      id: 'projects',
      title: 'Projects, read by project chats, tickets and local tasks',
      kinds: ['projects', 'project'],
    },
  ],
  // oxlint-disable-next-line visor/comments -- clients put the project folder between the two parts
  /** Who reads a memory of each kind; a project's names its folder between the two parts. */
  readers: {
    bot: 'Read by chats without a project.',
    projects: "Read by every project's chats, tickets and local tasks.",
    project: ['Read by every chat, ticket and local task in ', ' and its worktrees.'],
  },
  verdicts: {
    current: 'Still true',
    outdated: 'Outdated.',
    repeated: 'Repeated.',
    unknown: "Can't tell from the code. Left as it is.",
  },
  kept: 'Kept by you',
  budgetTitle: 'Memory budget',
  budgetAbout:
    'How many characters each file may hold. Every chat that reads a file reads all of it, so a bigger budget costs more each turn. Lowering one never deletes text: a file over it can only shrink until it fits.',
  budgets: {
    user: 'About you, USER.md',
    memory: 'Bot notes, MEMORY.md',
    project: 'Project memory, PROJECTS.md and each project',
    soul: 'Persona, SOUL.md',
  },
  entryLength: 'Longest entry',
  projectBudget: 'Memory budget',
} as const satisfies Record<
  | 'intro'
  | 'about'
  | 'reviewTitle'
  | 'reviewAbout'
  | 'empty'
  | 'kept'
  | 'budgetTitle'
  | 'budgetAbout'
  | 'entryLength'
  | 'projectBudget',
  string
> & {
  budgets: Record<MemoryBudget, string>;
  groups: readonly { id: string; title: string; kinds: readonly MemorySummary['kind'][] }[];
  readers: Record<Exclude<MemorySummary['kind'], 'project'>, string> & {
    project: readonly [string, string];
  };
  verdicts: Record<MemoryVerdict, string>;
};

const unique = (values: readonly unknown[]) => new Set(values).size === values.length;

const REVIEW_FIELDS = {
  enabled: z.boolean(),
  time: ClockTimeSchema,
  /** The days it runs, counted from Sunday like `Date.getDay()`; left out for every day. */
  days: z.optional(
    z
      .array(z.int().check(z.gte(0), z.lte(6)))
      .check(z.minLength(1, 'Choose at least one day.'), z.refine(unique)),
  ),
  timeZone: TimeZoneSchema,
};

export const MemoryReviewSettingsSchema = z.object({
  ...REVIEW_FIELDS,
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

export const MemoryReviewRunSchema = z.object({
  at: z.string(),
  outcome: z.enum(['reviewed', 'skipped', 'failed']),
  checked: z.number(),
  flagged: z.number(),
  chats: z.optional(z.array(z.object({ memory: MemoryIdSchema, chat: z.string() }))),
  error: z.optional(z.string()),
});

export type MemoryReviewRun = z.infer<typeof MemoryReviewRunSchema>;

const MemoryReviewViewSchema = z.object({
  settings: MemoryReviewSettingsSchema,
  nextAt: z.optional(z.string()),
  running: z.boolean(),
  recheckMs: z.optional(z.number()),
  /** Newest first. */
  runs: z.array(MemoryReviewRunSchema),
  status: z.array(z.string()),
});

export type MemoryReviewView = z.infer<typeof MemoryReviewViewSchema>;

export const MemoryOverviewSchema = z.object({
  enabled: z.boolean(),
  folder: z.string(),
  entryLimit: z.number(),
  memories: z.array(MemorySummarySchema),
  review: MemoryReviewViewSchema,
});

export type MemoryOverview = z.infer<typeof MemoryOverviewSchema>;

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
    text: z.optional(z.string().check(z.minLength(1), z.maxLength(MEMORY_ENTRY_RANGE.max))),
  })
  .check(z.refine(({ entry, text }) => entry !== undefined || text !== undefined));

export type MemoryEntryChange = z.infer<typeof MemoryEntryChangeSchema>;

export const MemoryKeepSchema = z.strictObject({ id: MemoryIdSchema, entry: z.string() });

export type MemoryKeep = z.infer<typeof MemoryKeepSchema>;
