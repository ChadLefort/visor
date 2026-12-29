import { OBJECT_ID } from '@visor/shared/git/commit-ids';
import { BRANCH_NAME, PULL_REQUEST_URL } from '@visor/shared/github/github';
import { MAX_JIRA_TEXT } from '@visor/shared/jira/jira-panel';
import { PositiveIdSchema } from '@visor/shared/shown-text';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';
import * as z from 'zod/mini';

export const TaskKeySchema = z.string().check(z.maxLength(100), z.refine(isTaskKey));

const NameSchema = z.string().check(z.minLength(1), z.maxLength(300));

const LongTextSchema = z.string().check(z.maxLength(100_000));

const PullUrlSchema = z.string().check(z.maxLength(300), z.regex(PULL_REQUEST_URL));

const CommitSchema = z.string().check(z.regex(OBJECT_ID));

// oxlint-disable-next-line visor/comments -- what git check-ref-format refuses that BRANCH_NAME lets through, and HEAD, which names no branch
const isBranch = (name: string) => !/\.\.|\.$|\.lock$|^head$/i.test(name);

const BranchSchema = z.string().check(z.regex(BRANCH_NAME), z.refine(isBranch));

// oxlint-disable-next-line visor/comments -- GitHub's limits for a pull request's title and description
const PULL_TEXT = {
  title: z.string().check(z.minLength(1), z.maxLength(256)),
  body: z.optional(z.string().check(z.maxLength(65_536))),
};

export const TicketAskSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('publish'),
    key: TaskKeySchema,
    repository: NameSchema,
    branch: BranchSchema,
    base: z.optional(BranchSchema),
    commit: CommitSchema,
    ...PULL_TEXT,
  }),
  z.object({ action: z.literal('pull'), key: TaskKeySchema, pull: PullUrlSchema }),
  z.object({
    action: z.literal('log'),
    key: TaskKeySchema,
    pull: PullUrlSchema,
    run: PositiveIdSchema,
    job: PositiveIdSchema,
  }),
  z.object({ action: z.literal('issue'), key: TaskKeySchema, issue: TaskKeySchema }),
  z.object({
    action: z.literal('move'),
    key: TaskKeySchema,
    issue: TaskKeySchema,
    to: NameSchema,
  }),
]);

export type TicketAsk = z.infer<typeof TicketAskSchema>;

export type TicketAction = TicketAsk['action'];

export type TicketAskOf<A extends TicketAction> = Extract<TicketAsk, { action: A }>;

const CheckSchema = z.object({
  name: NameSchema,
  state: NameSchema,
  failed: z.boolean(),
  job: z.optional(z.object({ run: PositiveIdSchema, job: PositiveIdSchema })),
});

const ReviewSchema = z.object({
  author: NameSchema,
  state: NameSchema,
  body: LongTextSchema,
  path: z.optional(z.string().check(z.maxLength(4096))),
  line: z.optional(z.int()),
});

export const TicketAnswers = {
  publish: z.object({ pull: PullUrlSchema, commit: CommitSchema }),
  pull: z.object({
    state: NameSchema,
    head: CommitSchema,
    checks: z.array(CheckSchema).check(z.maxLength(1000)),
    reviews: z.array(ReviewSchema).check(z.maxLength(1000)),
  }),
  log: z.object({ log: LongTextSchema }),
  issue: z.object({
    summary: NameSchema,
    status: NameSchema,
    description: z.string().check(z.maxLength(MAX_JIRA_TEXT)),
  }),
  move: z.object({ status: NameSchema }),
};

export type TicketAnswer<A extends TicketAction> = z.infer<(typeof TicketAnswers)[A]>;
