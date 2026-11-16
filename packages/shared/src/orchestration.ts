// How a conversation splits its work: the lines of a split the owner edits and starts, and the
// runs it becomes, each a conversation of its own that the one that started it keeps track of.
import * as z from 'zod/mini';

import { LinkedWaitingSchema, ModelChoiceSchema } from './types';
import { WorkflowIdSchema } from './workflow-config';

/** The most lines one split has, and so the most runs a conversation keeps at once. */
export const SPLIT_LINE_LIMIT = 12;

/** The most a line's brief says. */
export const SPLIT_BRIEF_LIMIT = 8000;

const LineIdSchema = z.string().check(z.regex(/^[a-z0-9-]{1,40}$/));

const oneLine = (max: number, empty: string) =>
  z.string().check(
    z.trim(),
    z.minLength(1, empty),
    z.maxLength(max, `Write up to ${max} characters.`),
    z.refine((value) => !/\p{Cc}/u.test(value), 'Write it on one line.'),
  );

/** One part of a split: the conversation it becomes once the owner starts the split. */
export const SplitLineSchema = z.strictObject({
  id: LineIdSchema,
  /** What the run is called everywhere it shows. */
  title: oneLine(120, 'Name this part.'),
  /** Everything the run is told: the goal, this part and where it fits beside the others. */
  brief: z
    .string()
    .check(
      z.trim(),
      z.minLength(1, 'Say what this part does.'),
      z.maxLength(SPLIT_BRIEF_LIMIT, `Write up to ${SPLIT_BRIEF_LIMIT} characters.`),
    ),
  /** The project it works in, by its folder; unset is the splitting conversation's own. */
  project: z.optional(z.string().check(z.minLength(1), z.maxLength(4096))),
  /** A plain chat with no stages, in place of a workflow. */
  chat: z.optional(z.literal(true)),
  /** The workflow it follows; unset is the one its project picks, or the default. */
  workflow: z.optional(WorkflowIdSchema),
  /** The model and thinking level it starts on; unset is the splitting conversation's own. */
  model: z.optional(ModelChoiceSchema),
});

export type SplitLine = z.infer<typeof SplitLineSchema>;

const uniqueIds = (lines: readonly SplitLine[]) =>
  new Set(lines.map((line) => line.id)).size === lines.length;

/** The lines of a split as the owner may change them before pressing Start. */
export const SplitLinesSchema = z
  .array(SplitLineSchema)
  .check(
    z.minLength(1, 'Keep at least one part.'),
    z.maxLength(SPLIT_LINE_LIMIT, `Split into up to ${SPLIT_LINE_LIMIT} parts.`),
    z.refine(uniqueIds, 'Give each part its own id.'),
  );

/** The owner's change to a split that hasn't started. */
export const EditSplitSchema = z.strictObject({ lines: SplitLinesSchema });

export type EditSplit = z.infer<typeof EditSplitSchema>;

/**
 * Where a run stands: `working`, `waiting` on the owner, `handed-back` once its work is back with
 * the conversation that started it, `stopped` by the owner, or `failed`.
 */
export const RUN_STATES = ['working', 'waiting', 'handed-back', 'stopped', 'failed'] as const;

export type RunState = (typeof RUN_STATES)[number];

/** A run as the conversation that started it shows it. */
export const RunSchema = z.object({
  /** The run's own conversation, by its key. */
  key: z.string(),
  /** The line of the split it came from. */
  line: LineIdSchema,
  title: z.string(),
  state: z.enum(RUN_STATES),
  /** What it waits on the owner for, while it waits. */
  waiting: z.optional(LinkedWaitingSchema),
  /** The stage it is in, by name, when it follows a workflow. */
  stage: z.optional(z.string()),
  project: z.optional(z.string()),
  workflow: z.optional(z.string()),
  model: z.optional(ModelChoiceSchema),
  /** The branch its work is on, once it has one. */
  branch: z.optional(z.string()),
});

export type Run = z.infer<typeof RunSchema>;

/** A conversation's split: the lines waiting for Start, and the runs it has started. */
export const SplitSchema = z.object({
  /** Lines the owner hasn't started yet: the first split, or more runs for one under way. */
  proposal: z.optional(z.object({ lines: z.array(SplitLineSchema) })),
  runs: z.array(RunSchema),
});

export type Split = z.infer<typeof SplitSchema>;

const WAITING_WORDS = {
  question: 'asks a question',
  approval: 'needs your approval',
  blocked: 'is blocked',
  failure: 'hit an error',
} as const;

/** Why a run waits on the owner, after its title, like "asks a question". */
export const runWaitingWords = (kind: keyof typeof WAITING_WORDS) => WAITING_WORDS[kind];
