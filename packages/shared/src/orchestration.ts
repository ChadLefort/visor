// How a conversation splits its work: the lines of a split the owner edits and starts, and the
// runs it becomes, each a conversation of its own that the one that started it keeps track of.
import * as z from 'zod/mini';

import { isSafeNext, KeySchema } from './link';
import { LinkedWaitingSchema, ModelChoiceSchema, RUN_STATES, RunPeerSchema } from './types';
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
  /**
   * The linked instance it runs on, by its address; unset is this one. There, `workflow` is only a
   * hint, since each instance has its own workflows.
   */
  instance: z.optional(z.string().check(z.minLength(1), z.maxLength(2048))),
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
  /** The linked instance it runs on, when it isn't this one. */
  instance: z.optional(RunPeerSchema),
  /** What stands in its way, in plain words, like an instance that didn't answer. */
  note: z.optional(z.string()),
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

const RunRefSchema = z.object({
  /** The conversation on the calling instance that started the run. */
  origin: KeySchema,
  /** The run's key there, which names it here too. */
  run: KeySchema,
  chat: z.optional(z.literal(true)),
});

/**
 * What one instance asks another about a run of its split: to `start` it there, `look` at how it
 * stands, pass it a `message`, or `stop` it. The instance it runs on keys it by the caller, the
 * origin and the run, so a repeated start finds the run it started.
 */
export const LinkedRunRequestSchema = z.discriminatedUnion('action', [
  z.extend(RunRefSchema, {
    action: z.literal('start'),
    summary: z.string().check(z.maxLength(300)),
    /** The conversation's page on the calling instance, for the run to link back to. */
    path: z.string().check(z.refine(isSafeNext)),
    title: z.string().check(z.minLength(1), z.maxLength(120)),
    brief: z.string().check(z.minLength(1), z.maxLength(SPLIT_BRIEF_LIMIT)),
    model: z.optional(ModelChoiceSchema),
    /** The repository it works in, by its origin remote, to find the checkout here. */
    repository: z.optional(z.string().check(z.maxLength(300))),
    /** A workflow id the calling instance named, which this one uses when it has one by that id. */
    workflow: z.optional(z.string().check(z.maxLength(40))),
    guarded: z.optional(z.literal(true)),
    sandboxed: z.optional(z.literal(true)),
  }),
  z.extend(RunRefSchema, { action: z.literal('look') }),
  z.extend(RunRefSchema, {
    action: z.literal('message'),
    message: z.string().check(z.minLength(1), z.maxLength(SPLIT_BRIEF_LIMIT)),
  }),
  z.extend(RunRefSchema, { action: z.literal('stop') }),
]);

export type LinkedRunRequest = z.infer<typeof LinkedRunRequestSchema>;

/**
 * A run as the instance it runs on sees it: where it stands, what it waits on and asks, its last
 * answer, its stage by that instance's name, and its branch with the commit at its tip. `mark`
 * changes each time it has something new to say.
 */
export const LinkedRunLookSchema = z.object({
  state: z.enum(RUN_STATES),
  waiting: z.optional(LinkedWaitingSchema),
  question: z.optional(z.string().check(z.maxLength(2000))),
  answer: z.optional(z.string().check(z.maxLength(20_000))),
  stage: z.optional(z.string().check(z.maxLength(200))),
  branch: z.optional(z.string().check(z.maxLength(250))),
  head: z.optional(z.string().check(z.regex(/^[0-9a-f]{40,64}$/))),
  mark: z.string().check(z.maxLength(500)),
});

export type LinkedRunLook = z.infer<typeof LinkedRunLookSchema>;

/**
 * The answer to a run request: the run's key and how it stands there, or why the instance it runs
 * on refused, in plain words. A refusal is an answer, not an error, so an error can only mean the
 * instance is away or too old to know runs.
 */
export const LinkedRunReplySchema = z.union([
  z.object({ refused: z.string().check(z.maxLength(2000)) }),
  z.object({ key: KeySchema, look: z.optional(LinkedRunLookSchema) }),
]);

export type LinkedRunReply = z.infer<typeof LinkedRunReplySchema>;

/** What one instance asks for a run's branch: the run, the repository, and whether in full. */
export const LinkedRunBundleRequestSchema = z.extend(RunRefSchema, {
  repository: z.string().check(z.maxLength(300)),
  full: z.optional(z.literal(true)),
});

export type LinkedRunBundleRequest = z.infer<typeof LinkedRunBundleRequestSchema>;
