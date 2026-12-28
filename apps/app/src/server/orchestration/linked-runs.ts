import { LinkedWaitingSchema, RUN_STATES } from '@visor/shared/chats/ticket';
import { OBJECT_ID } from '@visor/shared/git/commit-ids';
import {
  isSafeNext,
  KeySchema,
  MAX_ORIGIN_SUMMARY,
  PassedWordSchema,
} from '@visor/shared/link/link';
import { ModelChoiceSchema } from '@visor/shared/models/model-options';
import { SPLIT_BRIEF_LIMIT } from '@visor/shared/workflow/orchestration';
import * as z from 'zod/mini';

const RunRefSchema = z.object({
  origin: KeySchema,
  run: KeySchema,
  chat: z.optional(z.literal(true)),
  /**
   * Which try at starting the run this is: the same on every re-send, new when the owner starts it
   * afresh, so an earlier try's failure or stop never answers for a later one.
   */
  attempt: z.optional(z.string().check(z.regex(/^[a-z0-9-]{1,40}$/))),
});

/**
 * What one instance asks another about a run of its split: to `start` it there, `look` at how it
 * stands, pass it a `message`, or `stop` it. The instance it runs on keys it by the caller, the
 * origin and the run, so a repeated start finds the run it started.
 */
export const LinkedRunRequestSchema = z.discriminatedUnion('action', [
  z.extend(RunRefSchema, {
    action: z.literal('start'),
    summary: z.string().check(z.maxLength(MAX_ORIGIN_SUMMARY)),
    path: z.string().check(z.refine(isSafeNext)),
    title: z.string().check(z.minLength(1), z.maxLength(120)),
    brief: z.string().check(z.minLength(1), z.maxLength(SPLIT_BRIEF_LIMIT)),
    model: z.optional(ModelChoiceSchema),
    repository: z.optional(z.string().check(z.maxLength(300))),
    /** What the run's branch name starts with, when it isn't `origin`; older callers leave it out. */
    stem: z.optional(z.string().check(z.regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/))),
    workflow: z.optional(z.string().check(z.maxLength(40))),
    guarded: z.optional(z.literal(true)),
    sandboxed: z.optional(z.literal(true)),
    /** An automatic run, like a cron's, is behind it: it counts toward that instance's spend cap. */
    unattended: z.optional(z.literal(true)),
    carry: z.optional(z.object({ branch: z.string().check(z.maxLength(250)), from: KeySchema })),
    word: z.optional(PassedWordSchema),
  }),
  z.extend(RunRefSchema, { action: z.literal('look') }),
  /**
   * The conversation that started the run is gone: it stops if it still works, and stands alone, or
   * with `remove` is removed as the owner's Remove would. Older instances only release it.
   */
  z.extend(RunRefSchema, { action: z.literal('release'), remove: z.optional(z.literal(true)) }),
  z.extend(RunRefSchema, {
    action: z.literal('message'),
    id: z.optional(z.string().check(z.regex(/^[\w:-]{1,200}$/))),
    message: z.string().check(z.minLength(1), z.maxLength(SPLIT_BRIEF_LIMIT)),
    word: z.optional(PassedWordSchema),
  }),
  z.extend(RunRefSchema, { action: z.literal('stop') }),
]);

export type LinkedRunRequest = z.infer<typeof LinkedRunRequestSchema>;

/**
 * A run as the instance it runs on sees it: where it stands, what it waits on and asks, its last
 * answer, its stage by that instance's name, and its branch with the commit at its tip. `mark`
 * changes each time it has something new to say.
 */
const LinkedRunLookSchema = z.object({
  state: z.enum(RUN_STATES),
  waiting: z.optional(LinkedWaitingSchema),
  question: z.optional(z.string().check(z.maxLength(2000))),
  answer: z.optional(z.string().check(z.maxLength(20_000))),
  stage: z.optional(z.string().check(z.maxLength(200))),
  /** The provider of the model it runs on; older instances leave it out. */
  provider: z.optional(z.string().check(z.maxLength(100))),
  branch: z.optional(z.string().check(z.maxLength(250))),
  head: z.optional(z.string().check(z.regex(OBJECT_ID))),
  heard: z.optional(z.array(z.string().check(z.regex(/^[a-z0-9-]{1,40}$/))).check(z.maxLength(5))),
  unheard: z.optional(
    z.array(z.string().check(z.regex(/^[a-z0-9-]{1,40}$/))).check(z.maxLength(5)),
  ),
  /** Its worktree has changes not committed, which a move would leave behind. */
  dirty: z.optional(z.literal(true)),
  note: z.optional(z.string().check(z.maxLength(2000))),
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
  z.object({
    key: KeySchema,
    path: z.optional(z.string().check(z.refine(isSafeNext))),
    look: z.optional(LinkedRunLookSchema),
    /** It removed the run as it was asked to; older instances leave it out, having only released it. */
    removed: z.optional(z.literal(true)),
  }),
]);

export const PENDING_MARK = 'pending:';

export type LinkedRunReply = z.infer<typeof LinkedRunReplySchema>;

export const LinkedRunBundleRequestSchema = z.extend(RunRefSchema, {
  repository: z.string().check(z.maxLength(300)),
  full: z.optional(z.literal(true)),
  exec: z.optional(z.literal(true)),
  branch: z.optional(z.string().check(z.maxLength(250))),
});

export type LinkedRunBundleRequest = z.infer<typeof LinkedRunBundleRequestSchema>;

export const LinkedRepositoryRequestSchema = z.object({
  repository: z.string().check(z.minLength(1), z.maxLength(300)),
});

export const LinkedRepositoryReplySchema = z.object({
  has: z.boolean(),
  canClone: z.boolean(),
});

export const EXEC_COMMAND_LIMIT = 4000;
export const EXEC_TAIL_LIMIT = 6000;
export const EXEC_MINUTES_LIMIT = 120;
export const EXEC_KEEP_MS = 24 * 60 * 60_000;

export const START_WAIT_MS = 10 * 60_000;

const ExecRefSchema = z.object({
  origin: KeySchema,
  exec: z.string().check(z.regex(/^[a-z0-9-]{1,40}$/)),
});

export const LinkedRunExecRequestSchema = z.discriminatedUnion('action', [
  z.extend(ExecRefSchema, {
    action: z.literal('start'),
    repository: z.string().check(z.minLength(1), z.maxLength(300)),
    command: z.string().check(z.minLength(1), z.maxLength(EXEC_COMMAND_LIMIT)),
    minutes: z.number().check(z.int(), z.minimum(1), z.maximum(EXEC_MINUTES_LIMIT)),
  }),
  z.extend(ExecRefSchema, { action: z.literal('look') }),
  z.extend(ExecRefSchema, { action: z.literal('stop') }),
]);

export type LinkedRunExecRequest = z.infer<typeof LinkedRunExecRequestSchema>;

export const LinkedRunExecReplySchema = z.union([
  z.object({ refused: z.string().check(z.maxLength(2000)) }),
  z.object({ state: z.literal('working') }),
  z.object({
    state: z.literal('finished'),
    exitCode: z.optional(z.number().check(z.int())),
    timedOut: z.optional(z.literal(true)),
    tail: z.string().check(z.maxLength(EXEC_TAIL_LIMIT)),
  }),
  z.object({ state: z.literal('failed'), note: z.string().check(z.maxLength(2000)) }),
]);

export type LinkedRunExecReply = z.infer<typeof LinkedRunExecReplySchema>;
