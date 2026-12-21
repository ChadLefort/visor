import * as z from 'zod/mini';

import { githubLink } from '../ci/external-links';
import type { ExternalLink } from '../ci/external-links';
import { OBJECT_ID } from '../git/commit-ids';
import { ticketKeys } from '../jira/jira-panel';
import { PositiveIdSchema, shownText, UNSAFE_NAME_CHARACTERS } from '../shown-text';
import {
  issuePaths,
  lenient,
  looseList,
  LooseTextSchema,
  ObjectOrEmptySchema,
  parseOrThrow,
} from '../wire';
import { WORK_STAGES } from './work-stage';

export const PULL_REQUEST_URL = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)$/;
const PULL_REQUEST_PREFIX = new RegExp(PULL_REQUEST_URL.source.slice(0, -1));
export const PULL_REQUEST_IN_TEXT = new RegExp(PULL_REQUEST_URL.source.slice(1, -1));

const pullParts = (match: RegExpExecArray | null) => {
  const [, owner, repo, number] = match ?? [];

  return owner && repo && number ? { owner, repo, number } : undefined;
};

export const parsePullUrl = (url: string) => pullParts(PULL_REQUEST_URL.exec(url));

export const parsePullPrefix = (url: string) => pullParts(PULL_REQUEST_PREFIX.exec(url));

export const BRANCH_NAME = /^[A-Za-z0-9][\w.-]{0,119}$/;

export const branchBelongsTo = (branch: string, key: string) =>
  branch === key || branch.startsWith(`${key}-`);

export const GithubCheckStateSchema = z.enum(['passed', 'failed', 'running', 'neutral', 'none']);

export type GithubCheckState = z.infer<typeof GithubCheckStateSchema>;

const FAILED = new Set(['failure', 'timed_out', 'startup_failure', 'action_required', 'error']);
const WAITING = new Set(['pending', 'expected']);

/**
 * One check's state from GitHub's status and conclusion, in either case. Anything unfinished runs,
 * even with a re-run's stale conclusion. A status context passes its state as a finished
 * conclusion. Cancelled, skipped and anything unrecognized are neutral.
 */
export const checkState = (status: string, conclusion: string | null): GithubCheckState => {
  if (status.toLowerCase() !== 'completed') return 'running';

  const outcome = conclusion?.toLowerCase();

  if (outcome === 'success') return 'passed';

  if (!outcome) return 'neutral';

  if (FAILED.has(outcome)) return 'failed';

  return WAITING.has(outcome) ? 'running' : 'neutral';
};

const objectOrEmpty = <Shape extends z.core.$ZodLooseShape>(shape: Shape) =>
  z.pipe(ObjectOrEmptySchema, z.looseObject(shape));

export const statusState = (state: unknown): GithubCheckState => {
  switch (LooseTextSchema.parse(state).toUpperCase()) {
    case 'SUCCESS':
      return 'passed';
    case 'FAILURE':
    case 'ERROR':
      return 'failed';
    case 'PENDING':
    case 'EXPECTED':
      return 'running';
    default:
      return 'none';
  }
};

export const GithubLabelSchema = z.object({
  name: z.string(),
  color: z.optional(z.string().check(z.regex(/^[0-9a-f]{6}$/))),
  description: z.optional(z.string()),
});

export type GithubLabel = z.infer<typeof GithubLabelSchema>;

const PULL_STATES = ['open', 'closed', 'merged'] as const;

export const GithubPullsQuerySchema = z.object({
  state: z._default(z.enum(PULL_STATES), 'open'),
});

export type GithubPullsQuery = z.infer<typeof GithubPullsQuerySchema>;

export const GithubPullQuerySchema = z.object({
  fresh: z.optional(z.enum(['1'])),
});

export const AUTHORED_PULLS_LIMIT = 50;

export const EVERY_PULL_LIMIT = 100;

/** Where a pull request sits in a GitHub stack; position 1 is the closest to the base branch. */
export const GithubStackPlaceSchema = z.object({
  number: z.number(),
  position: z.number(),
  size: z.number(),
});

export type GithubStackPlace = z.infer<typeof GithubStackPlaceSchema>;

export const GithubPullSchema = z.object({
  repository: z.string(),
  number: z.number(),
  title: z.string(),
  url: z.string(),
  author: z.string(),
  draft: z.boolean(),
  state: z.enum(PULL_STATES),
  branch: z.string(),
  base: z.string(),
  additions: z.number(),
  deletions: z.number(),
  review: z.enum(['approved', 'changes', 'required', 'none']),
  mergeable: z.enum(['mergeable', 'conflicting', 'unknown']),
  checks: GithubCheckStateSchema,
  labels: z.array(GithubLabelSchema),
  updatedAt: z.string(),
  // oxlint-disable-next-line visor/comments
  /** Left out where gh's JSON can't say, as `gh pr list` has no viewerCanUpdate. */
  editable: z.optional(z.boolean()),
  /** The head commit, so a check that fails again on a new push is a new failure. */
  head: z.optional(z.string()),
  stack: z.optional(GithubStackPlaceSchema),
  linked: z.optional(z.boolean()),
  stage: z.enum(WORK_STAGES),
  statusLabel: z.string(),
  standing: z.enum(['attention', 'waiting', 'ready', 'draft', 'closed']),
  reviewStanding: z.enum(['ready', 'attention', 'closed']),
});

export type GithubPull = z.infer<typeof GithubPullSchema>;

// GitHub's words for a pull request's state, review decision and mergeability, as the app spells
// them; anything else is open, unreviewed or not yet known.
export const GITHUB_PULL_STATES: Record<string, GithubPull['state']> = {
  CLOSED: 'closed',
  MERGED: 'merged',
};

export const GITHUB_REVIEW_DECISIONS: Record<string, GithubPull['review']> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes',
  REVIEW_REQUIRED: 'required',
};

export const GITHUB_MERGEABLE: Record<string, GithubPull['mergeable']> = {
  MERGEABLE: 'mergeable',
  CONFLICTING: 'conflicting',
};

export const pullId = (pull: GithubPull) => `${pull.repository}#${pull.number}`;

export const uniquePulls = (pulls: GithubPull[]) =>
  [...new Map(pulls.map((pull) => [pullId(pull), pull])).values()].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );

export const pullTicket = (
  pull: Pick<GithubPull, 'branch' | 'title'>,
  projectKeys: readonly string[],
) =>
  ticketKeys(projectKeys, pull.branch, 'branch')[0] ??
  ticketKeys(projectKeys, pull.title, 'title')[0];

/**
 * GitHub's merge state: `unstable` has failing checks that aren't required, `blocked` waits on
 * required reviews or checks, `behind` needs the base branch merged in first.
 */
export const GithubMergeStatusSchema = z.enum([
  'clean',
  'unstable',
  'blocked',
  'behind',
  'conflicting',
  'draft',
  'unknown',
]);

const GithubStackSchema = z.object({
  number: z.number(),
  base: z.string(),
  pulls: z.array(
    z.object({
      number: z.number(),
      title: z.string(),
      branch: z.string(),
      state: z.enum(PULL_STATES),
      draft: z.boolean(),
      position: z.number(),
      status: GithubMergeStatusSchema,
      stage: z.enum(WORK_STAGES),
      statusLabel: z.string(),
    }),
  ),
});

export type GithubStack = z.infer<typeof GithubStackSchema>;

export const GithubPullsSchema = z.object({
  login: z.string(),
  authored: z.array(GithubPullSchema),
  reviewing: z.array(GithubPullSchema),
});

export type GithubPulls = z.infer<typeof GithubPullsSchema>;

export type GithubOverview = { open: GithubPulls; every: GithubPull[]; merged: GithubPulls };

export const GithubCheckSchema = z.object({
  name: z.string(),
  workflow: z.optional(z.string()),
  state: GithubCheckStateSchema,
  url: z.optional(z.string()),
  runId: z.optional(z.number()),
  jobId: z.optional(z.number()),
});

export type GithubCheck = z.infer<typeof GithubCheckSchema>;

export const GithubCommentSchema = z.object({
  author: z.string(),
  /** Their photo on GitHub's avatar host, which the app serves through its own route. */
  avatar: z.optional(z.string()),
  body: z.string(),
  createdAt: z.string(),
  review: z.optional(z.enum(['approved', 'changes', 'commented'])),
  collaborator: z.optional(z.boolean()),
  collapsed: z.optional(z.boolean()),
});

export type GithubComment = z.infer<typeof GithubCommentSchema>;

export const GITHUB_REVIEW_STATES: Record<string, NonNullable<GithubComment['review']>> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes',
  COMMENTED: 'commented',
};

export const GithubThreadSchema = z.object({
  id: z.string(),
  path: z.string(),
  side: z.enum(['old', 'new']),
  line: z.number(),
  startLine: z.optional(z.number()),
  resolved: z.boolean(),
  outdated: z.boolean(),
  resolvable: z.boolean(),
  unresolvable: z.boolean(),
  replyable: z.boolean(),
  comments: z.array(GithubCommentSchema),
});

export type GithubThread = z.infer<typeof GithubThreadSchema>;

export const GithubReviewerSchema = z.object({
  login: z.string(),
  avatar: z.optional(z.string()),
  state: z.enum(['requested', 'approved', 'changes', 'commented']),
  /** A team's slug, which asks it again or takes it off; people go by their login. */
  team: z.optional(z.string()),
});

export type GithubReviewer = z.infer<typeof GithubReviewerSchema>;

export const GithubReviewerCandidateSchema = z.object({
  login: z.string(),
  name: z.optional(z.string()),
  avatar: z.optional(z.string()),
  suggested: z.boolean(),
});

export type GithubReviewerCandidate = z.infer<typeof GithubReviewerCandidateSchema>;

export const GITHUB_MERGE_METHODS = ['MERGE', 'SQUASH', 'REBASE'] as const;

export type GithubMergeMethod = (typeof GITHUB_MERGE_METHODS)[number];

export const GithubMergeSchema = z.object({
  methods: z.array(z.enum(GITHUB_MERGE_METHODS)),
  preferred: z.enum(GITHUB_MERGE_METHODS),
  status: GithubMergeStatusSchema,
  /** An admin can merge a blocked or behind pull request anyway. */
  bypass: z.boolean(),
  /** The head commit the page shows; a merge of anything newer fails. */
  head: z.string(),
  merged: z.optional(
    z.object({
      at: z.optional(z.string()),
      by: z.optional(z.string()),
      commit: z.optional(z.string()),
    }),
  ),
  closedAt: z.optional(z.string()),
});

export type GithubMerge = z.infer<typeof GithubMergeSchema>;

export const GithubPullDetailSchema = z.object({
  pull: GithubPullSchema,
  merge: GithubMergeSchema,
  reviewers: z.array(GithubReviewerSchema),
  authorAvatar: z.optional(z.string()),
  /** Who gh is signed in as; GitHub doesn't let you approve your own pull request. */
  viewer: z.string(),
  body: z.string(),
  /** Whether the viewer can change labels, which takes triage access to the repository. */
  labelable: z.boolean(),
  checks: z.array(GithubCheckSchema),
  comments: z.array(GithubCommentSchema),
  threads: z.array(GithubThreadSchema),
  stack: z.optional(GithubStackSchema),
});

export type GithubPullDetail = z.infer<typeof GithubPullDetailSchema>;

const GithubRunSchema = z.object({
  repository: z.string(),
  id: z.number(),
  title: z.string(),
  workflow: z.string(),
  branch: z.string(),
  event: z.string(),
  state: GithubCheckStateSchema,
  url: z.string(),
  createdAt: z.string(),
});

export type GithubRun = z.infer<typeof GithubRunSchema>;

export const GithubJobSchema = z.object({
  id: z.number(),
  name: z.string(),
  state: GithubCheckStateSchema,
  url: z.optional(z.string()),
  steps: z.array(z.object({ name: z.string(), state: GithubCheckStateSchema })),
});

export type GithubJob = z.infer<typeof GithubJobSchema>;

export const GithubRunDetailSchema = z.object({
  run: GithubRunSchema,
  jobs: z.array(GithubJobSchema),
});

export type GithubRunDetail = z.infer<typeof GithubRunDetailSchema>;

export const GithubJobLogSchema = z.object({
  text: z.string(),
  truncated: z.boolean(),
  sections: z.array(z.object({ step: z.string(), lines: z.array(z.string()) })),
});

export type GithubJobLog = z.infer<typeof GithubJobLogSchema>;

export const GITHUB_REPOSITORY = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;

export const splitRepository = (repository: string) => {
  const [owner = '', name = '', ...rest] = repository.split('/');

  return rest.length ? { owner: '', name: '' } : { owner, name };
};

// oxlint-disable-next-line visor/comments -- the owner can rename a project, but not its checkout
// By folder, since a project's name is the owner's to change.
export const repositoryCheckouts = <P extends { path: string }>(
  projects: readonly P[],
  repository: string,
) => {
  const { name } = splitRepository(repository);

  return projects.filter(({ path }) => name && path.split('/').at(-1) === name);
};

export const repositoryCheckout = (projects: readonly { path: string }[], repository: string) => {
  const [project, ...others] = repositoryCheckouts(projects, repository);

  return others.length ? undefined : project?.path;
};

const writing = (limit: number, required: boolean) => {
  const error = `Write ${required ? 'up to' : 'at most'} ${limit} characters.`;

  return z
    .string({ error })
    .check(
      z.maxLength(limit, { error }),
      z.trim(),
      ...(required ? [z.minLength(1, { error })] : []),
    );
};

const optionalWriting = (limit: number) => z._default(writing(limit, false), '');

// oxlint-disable-next-line visor/comments -- GitHub API body size limit
/** GitHub's cap on a comment, review or pull request description body. */
export const MAX_GITHUB_BODY = 65_000;

export const GithubCommentInputSchema = z.object({ body: writing(MAX_GITHUB_BODY, true) });

export const GithubDescriptionInputSchema = z.object({
  body: z
    .string({ error: 'Write a description.' })
    .check(
      z.maxLength(MAX_GITHUB_BODY, { error: `Write at most ${MAX_GITHUB_BODY} characters.` }),
      z.trim(),
    ),
});

const noControl = (value: string) => !Array.from(value).some((char) => char.charCodeAt(0) < 32);

/** Puts a label from the repository on a pull request, or takes one off; GitHub caps names at 50. */
export const GithubLabelChangeSchema = z.object({
  action: z.enum(['add', 'remove'], { error: 'Add a label or take one off.' }),
  name: z.string({ error: 'Pick a label.' }).check(
    z.refine((name) => Boolean(name.trim()) && name.length <= 50 && noControl(name), {
      error: 'Pick a label.',
    }),
  ),
});

export type GithubLabelChange = z.infer<typeof GithubLabelChangeSchema>;

const ThreadIdSchema = z
  .string({ error: 'Pick a thread.' })
  .check(z.regex(/^[\w-]{1,100}$/, { error: 'Pick a thread.' }));

export const GithubThreadInputSchema = z.object({ thread: ThreadIdSchema });

export const GithubThreadReplySchema = z.object({
  thread: ThreadIdSchema,
  body: writing(MAX_GITHUB_BODY, true),
});

export type GithubThreadReply = z.infer<typeof GithubThreadReplySchema>;

export const GithubViewedInputSchema = z.object({
  path: z
    .string({ error: 'Pick a file.' })
    .check(z.minLength(1, { error: 'Pick a file.' }), z.maxLength(1000, { error: 'Pick a file.' })),
  viewed: z.boolean({ error: 'Say whether the file is viewed.' }),
});

export type GithubViewedFiles = { paths: string[] };

/** A GitHub user or organization login, which goes into a request as it is. */
export const GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

const TEAM = /^[A-Za-z0-9][\w.-]{0,99}$/;

export const GithubReviewerChangeSchema = z
  .object({
    action: z.enum(['request', 'remove'], { error: 'Ask for a review or take one back.' }),
    login: z.string({ error: 'Pick someone to review.' }),
    team: z.optional(
      z
        .string({ error: 'Pick a team to review.' })
        .check(z.regex(TEAM, { error: 'Pick a team to review.' })),
    ),
  })
  .check(
    // A team goes by its name, which needn't look like a login.
    z.refine(
      ({ login, team }) => GITHUB_LOGIN.test(login) || (team !== undefined && Boolean(login)),
      {
        error: 'Pick someone to review.',
      },
    ),
  );

export type GithubReviewerChange = z.infer<typeof GithubReviewerChangeSchema>;

const headCommit = (error: string) =>
  z.string({ error }).check(z.regex(/^[0-9a-f]{40}$/, { error }));

/**
 * The owner merging a pull request from its page, as of the head commit they saw. In a stack it
 * takes the open pull requests below it too. `bypass` skips the rules an admin may skip.
 */
export const GithubMergeInputSchema = z.object({
  method: z.enum(GITHUB_MERGE_METHODS, { error: 'Choose how to merge.' }),
  head: headCommit('Reload the pull request and merge again.'),
  bypass: z.optional(z.boolean()),
});

export type GithubMergeInput = z.infer<typeof GithubMergeInputSchema>;

/**
 * How a merge ended: `pending` is still running on GitHub after Visor stopped waiting, and
 * `enqueued` joined a merge queue.
 */
export const GithubMergeResultSchema = z.object({
  status: z.enum(['merged', 'enqueued', 'pending']),
});

export type GithubMergeResult = z.infer<typeof GithubMergeResultSchema>;

export const GithubRerunInputSchema = z.object({ mode: z.enum(['failed', 'all']) });

export type GithubRerunInput = z.infer<typeof GithubRerunInputSchema>;

const GITHUB_REVIEW_EVENTS = ['COMMENT', 'APPROVE', 'REQUEST_CHANGES'] as const;

export type GithubReviewEvent = (typeof GITHUB_REVIEW_EVENTS)[number];

export const GITHUB_REVIEW_LABELS: Record<GithubReviewEvent, string> = {
  COMMENT: 'Comment',
  APPROVE: 'Approve',
  REQUEST_CHANGES: 'Request changes',
};

// oxlint-disable-next-line visor/comments -- GitHub API review rules
/** GitHub rejects an empty comment-only review, and asking for changes needs a reason. */
export const reviewAccepts = (review: {
  event: GithubReviewEvent;
  body: string;
  comments: number;
}) => review.event === 'APPROVE' || review.comments > 0 || Boolean(review.body.trim());

const lineNumber = z
  .int({ error: 'Review comments need line numbers.' })
  .check(z.gte(1, { error: 'Review comments need line numbers.' }));

const ReviewCommentSchema = z
  .object(
    {
      side: z.enum(['old', 'new'], { error: 'Pick a side of the diff.' }),
      start: lineNumber,
      end: lineNumber,
      path: writing(1000, true),
      body: writing(MAX_GITHUB_BODY, true),
    },
    { error: 'Pick a side of the diff.' },
  )
  .check(
    z.refine(({ start, end }) => start <= end, { error: 'A comment range starts before it ends.' }),
  );

export const GithubReviewInputSchema = z
  .object({
    event: z.enum(GITHUB_REVIEW_EVENTS, { error: 'Choose Comment, Approve or Request changes.' }),
    head: headCommit('Reload the pull request and review again.'),
    comments: z
      .array(ReviewCommentSchema, { error: 'A review takes up to 100 inline comments.' })
      .check(z.maxLength(100, { error: 'A review takes up to 100 inline comments.' })),
    body: optionalWriting(MAX_GITHUB_BODY),
  })
  .check(
    z.refine(
      ({ event, body, comments }) => reviewAccepts({ event, body, comments: comments.length }),
      { error: 'Add a comment or an inline note to submit this review.' },
    ),
  );

export type GithubReviewInput = z.infer<typeof GithubReviewInputSchema>;

export const GUIDED_REVIEW = 'Guided review of';

export const GithubPullChatQuerySchema = z.object({
  kind: z._default(z.enum(['ask', 'guided']), 'ask'),
});

export const GithubPullChatSchema = z.object({
  content: z.string(),
  context: z.string(),
  folder: z.optional(z.string()),
});

export type GithubPullChat = z.infer<typeof GithubPullChatSchema>;

const ActionNodeSchema = objectOrEmpty({ status: LooseTextSchema, conclusion: LooseTextSchema });

const actionState = (node: z.output<typeof ActionNodeSchema>) =>
  checkState(node.status, node.conclusion);

export const ACTION_RUN_FIELDS =
  'databaseId,displayTitle,workflowName,status,conclusion,headBranch,event,url,createdAt,headSha,attempt';

export const ACTION_JOBS_LIMIT = 50;

export const ACTION_STEPS_LIMIT = 100;

const ActionStepsSchema = z.nullish(z.array(ActionNodeSchema));

const ActionRunSchema = objectOrEmpty({
  status: LooseTextSchema,
  conclusion: LooseTextSchema,
  displayTitle: LooseTextSchema,
  workflowName: LooseTextSchema,
  event: LooseTextSchema,
  createdAt: LooseTextSchema,
  jobs: looseList(z.unknown()),
});

/**
 * One job, from `gh run view --json jobs` or the REST jobs page (`rest`). Ids, URLs and heads stay
 * unknown, for the reader to hold to what it expects.
 */
const parseActionJob = (value: unknown, rest: boolean) => {
  const job = ActionNodeSchema.parse(value);
  const steps = ActionStepsSchema.safeParse(job.steps);

  return {
    id: rest ? job.id : job.databaseId,
    name: job.name,
    state: actionState(job),
    finished: job.status === 'completed',
    url: rest ? job.html_url : job.url,
    runId: job.run_id,
    attempt: job.run_attempt,
    head: job.head_sha,
    steps:
      steps.data?.map((step) => ({
        number: step.number,
        name: step.name,
        state: actionState(step),
      })) ?? null,
    invalidSteps: !steps.success,
  };
};

export const parseActionRun = (value: unknown) => {
  const run = ActionRunSchema.parse(value);

  return {
    id: run.databaseId,
    title: run.displayTitle,
    workflow: run.workflowName,
    branch: run.headBranch,
    head: run.headSha,
    attempt: run.attempt,
    event: run.event,
    state: actionState(run),
    url: run.url,
    createdAt: run.createdAt,
    jobs: run.jobs.map((job) => parseActionJob(job, false)),
  };
};

export type ActionRun = ReturnType<typeof parseActionRun>;

export type ActionJob = ReturnType<typeof parseActionJob>;

export const githubRun = (repository: string, run: ActionRun): GithubRun | undefined =>
  typeof run.id === 'number'
    ? {
        repository,
        id: run.id,
        title: run.title,
        workflow: run.workflow,
        branch: LooseTextSchema.parse(run.branch),
        event: run.event,
        state: run.state,
        url: LooseTextSchema.parse(run.url),
        createdAt: run.createdAt,
      }
    : undefined;

export const githubJob = (job: ActionJob): GithubJob | undefined =>
  typeof job.id === 'number'
    ? {
        id: job.id,
        name: LooseTextSchema.parse(job.name),
        state: job.state,
        url: LooseTextSchema.parse(job.url) || undefined,
        steps: (job.steps ?? []).map((step) => ({
          name: LooseTextSchema.parse(step.name),
          state: step.state,
        })),
      }
    : undefined;

const OptionalTextSchema = z.catch(z.optional(z.string()), undefined);

const RollupCheckSchema = lenient({
  context: OptionalTextSchema,
  name: OptionalTextSchema,
  state: z.optional(z.unknown()),
  targetUrl: LooseTextSchema,
  detailsUrl: LooseTextSchema,
  status: LooseTextSchema,
  conclusion: LooseTextSchema,
  workflowName: LooseTextSchema,
  checkSuite: lenient({
    workflowRun: lenient({ workflow: lenient({ name: LooseTextSchema }) }),
  }),
});

/**
 * One check in a pull request's status rollup: a status context, or a check run with the Actions
 * job its link names. gh's `--json statusCheckRollup` names a check run's workflow
 * `workflowName`; GraphQL nests it under the check suite.
 */
export const parseGithubCheck = (value: unknown): GithubCheck | undefined => {
  const node = RollupCheckSchema.parse(value);

  if (node.context !== undefined) {
    return {
      name: node.context,
      state: statusState(node.state),
      url: node.targetUrl || undefined,
    };
  }

  if (node.name === undefined) return undefined;

  const job = node.detailsUrl.match(/\/actions\/runs\/(\d+)\/job\/(\d+)/);
  const workflow = node.workflowName || node.checkSuite.workflowRun.workflow.name;

  return {
    name: node.name,
    workflow: workflow || undefined,
    state: checkState(node.status, node.conclusion),
    url: node.detailsUrl || undefined,
    ...(job ? { runId: Number(job[1]), jobId: Number(job[2]) } : {}),
  };
};

export class GithubDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GithubDataError';
  }
}

const ActionJobsPageSchema = z
  .object({
    jobs: z.array(z.unknown()).check(z.maxLength(ACTION_JOBS_LIMIT)),
    total_count: z.int(),
  })
  .check(z.refine((page) => page.total_count >= page.jobs.length));

export const parseActionJobsPage = (value: unknown) => {
  const data = parseOrThrow(
    ActionJobsPageSchema,
    value,
    () => new GithubDataError('Invalid GitHub jobs page.'),
  );

  return {
    jobs: data.jobs.map((job) => parseActionJob(job, true)),
    totalCount: data.total_count,
  };
};

const wrongShape = (error: z.core.$ZodError) =>
  new GithubDataError(`GitHub returned metadata of the wrong shape at ${issuePaths(error)}.`);

// Check, workflow, run and branch names are the repository's own, like "🧑‍💻 Lint", so only control
// characters and bidirectional overrides are refused.
const NameSchema = shownText(200, UNSAFE_NAME_CHARACTERS);

const PullChecksSchema = z
  .array(
    z.object({
      name: NameSchema,
      workflow: z.nullable(NameSchema),
      link: LooseTextSchema,
      state: NameSchema,
      bucket: NameSchema,
    }),
  )
  .check(z.maxLength(500));

export type PullCheck = { context: string; state: string; bucket: string; link?: ExternalLink };

/**
 * `gh pr checks --json name,state,bucket,workflow,link`, sorted, each with the Actions run its
 * link names. A check's own link is never trusted: only a verified Actions job gives one.
 */
export const parsePullChecks = (value: unknown) =>
  parseOrThrow(PullChecksSchema, value, wrongShape)
    .map(({ name, workflow, link, state, bucket }) => {
      const run = /\/actions\/runs\/(\d+)\//.exec(link)?.[1];

      const check: PullCheck = {
        context: workflow ? `${workflow}/${name}` : name,
        state,
        bucket,
        link: {
          state: 'unavailable',
          reason: 'External checks do not provide verified Actions job logs.',
        },
      };

      return { check, run: run ? Number(run) : undefined };
    })
    .sort(
      (a, b) =>
        a.check.context.localeCompare(b.check.context) ||
        a.check.state.localeCompare(b.check.state),
    );

export type WorkflowRun = {
  id: number;
  /** The workflow file's id, since two workflows can share a name. */
  workflow?: number;
  name: string;
  head: string;
  status: string;
  conclusion: string;
  link?: ExternalLink;
  attempt?: number;
};

export const WORKFLOW_RUN_FIELDS =
  'databaseId,headSha,status,conclusion,name,url,attempt,workflowDatabaseId';

const WorkflowRunHeadSchema = z.object({ headSha: shownText(64, UNSAFE_NAME_CHARACTERS) });

const WorkflowRunSchema = z.object({
  databaseId: PositiveIdSchema,
  attempt: z.optional(PositiveIdSchema),
  workflowDatabaseId: z.optional(PositiveIdSchema),
  url: z.optional(z.unknown()),
  name: NameSchema,
  status: NameSchema,
  conclusion: z.nullable(NameSchema),
});

const WorkflowRunsSchema = z.array(z.unknown()).check(z.maxLength(100));

export const parseWorkflowRuns = (value: unknown, repository: string, head: string) =>
  parseOrThrow(WorkflowRunsSchema, value, wrongShape)
    .map((item): WorkflowRun => {
      const { headSha } = parseOrThrow(WorkflowRunHeadSchema, item, wrongShape);

      if (!OBJECT_ID.test(headSha)) throw new GithubDataError('Invalid GitHub head identity.');

      if (headSha !== head) {
        throw new GithubDataError('GitHub returned workflow runs for a different head.');
      }

      const run = parseOrThrow(WorkflowRunSchema, item, wrongShape);

      return {
        id: run.databaseId,
        ...(run.attempt !== undefined ? { attempt: run.attempt } : {}),
        ...(run.workflowDatabaseId !== undefined ? { workflow: run.workflowDatabaseId } : {}),
        link: githubLink(run.url, repository, { run: run.databaseId }),
        head: headSha,
        name: run.name,
        status: run.status,
        conclusion: run.conclusion ?? '',
      };
    })
    .sort((a, b) => a.id - b.id);
