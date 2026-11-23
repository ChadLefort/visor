// What the GitHub view shows: the owner's open pull requests, review requests and Actions runs.
import * as z from 'zod/mini';

import { type ExternalLink, githubLink } from './ci/external-links';
import { ticketKeys } from './jira-panel';
import { list, type Raw, record, strictShape, text, UNSAFE_NAME_CHARACTERS } from './json-shape';
import { WORK_STAGES } from './work-stage';

export const PULL_REQUEST_URL = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)$/;
export const PULL_REQUEST_PREFIX = new RegExp(PULL_REQUEST_URL.source.slice(0, -1));
export const PULL_REQUEST_IN_TEXT = new RegExp(PULL_REQUEST_URL.source.slice(1, -1));

/** A git object id: SHA-1, or SHA-256 in a repository that uses it. */
export const OBJECT_ID = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/;

/** A branch name an agent may create: plain characters, starting with a letter or digit. */
export const BRANCH_NAME = /^[A-Za-z0-9][\w.-]{0,119}$/;

/** Whether a branch is the task's own: named for its key, alone or with a description after. */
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

/** A status context's state, or a whole rollup's; anything unrecognized has no checks. */
export const statusState = (state: unknown): GithubCheckState => {
  switch (text(state).toUpperCase()) {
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

/** A label on an issue or pull request, with GitHub's hex color when it has a valid one. */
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
  /** The head commit, so a check that fails again on a new push is a new failure. */
  head: z.optional(z.string()),
  stack: z.optional(GithubStackPlaceSchema),
  /** A conversation points at it or finished a part on it; only the GitHub lists' answer says. */
  linked: z.optional(z.boolean()),
  /** Where it stands and that in words, as `pullStage` and `pullStatusLabel` read it. */
  stage: z.enum(WORK_STAGES),
  statusLabel: z.string(),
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

/**
 * The Jira ticket a pull request is named after, from its branch or else its title, from one of
 * `projectKeys`. Only the server can ask Jira whether the issue exists.
 */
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

export type GithubMergeStatus = z.infer<typeof GithubMergeStatusSchema>;

export const GithubStackSchema = z.object({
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

export const GithubCheckSchema = z.object({
  name: z.string(),
  workflow: z.optional(z.string()),
  state: GithubCheckStateSchema,
  url: z.optional(z.string()),
  /** Set for GitHub Actions jobs, whose steps and log the app can read. */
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
  /** Whether GitHub says the author owns, belongs to or collaborates on the repository. */
  collaborator: z.optional(z.boolean()),
  /** A workflow's report, like coverage or a preview, which pages show folded until it's opened. */
  collapsed: z.optional(z.boolean()),
});

export type GithubComment = z.infer<typeof GithubCommentSchema>;

/** What a submitted review says, for its comment and its reviewer. */
export const GITHUB_REVIEW_STATES: Record<string, NonNullable<GithubComment['review']>> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes',
  COMMENTED: 'commented',
};

/** An inline review thread on the pull request's diff. */
export const GithubThreadSchema = z.object({
  /** GitHub's id for the thread, which resolving it names. */
  id: z.string(),
  path: z.string(),
  side: z.enum(['old', 'new']),
  line: z.number(),
  startLine: z.optional(z.number()),
  resolved: z.boolean(),
  outdated: z.boolean(),
  /** The viewer may resolve it: it's open and GitHub lets them. */
  resolvable: z.boolean(),
  comments: z.array(GithubCommentSchema),
});

export type GithubThread = z.infer<typeof GithubThreadSchema>;

/** Someone asked to review, or who has: `requested` while their review is still owed. */
export const GithubReviewerSchema = z.object({
  login: z.string(),
  /** Their photo on GitHub's avatar host, which the app serves through its own route. */
  avatar: z.optional(z.string()),
  state: z.enum(['requested', 'approved', 'changes', 'commented']),
  /** A team's slug, which asks it again or takes it off; people go by their login. */
  team: z.optional(z.string()),
});

export type GithubReviewer = z.infer<typeof GithubReviewerSchema>;

/** Someone who can be asked to review: GitHub's suggestions first, then the repository's people. */
export const GithubReviewerCandidateSchema = z.object({
  login: z.string(),
  name: z.optional(z.string()),
  avatar: z.optional(z.string()),
  suggested: z.boolean(),
});

export type GithubReviewerCandidate = z.infer<typeof GithubReviewerCandidateSchema>;

export const GITHUB_MERGE_METHODS = ['MERGE', 'SQUASH', 'REBASE'] as const;

export type GithubMergeMethod = (typeof GITHUB_MERGE_METHODS)[number];

/** What merging needs: the repository's methods, the owner's usual one and where GitHub stands. */
export const GithubMergeSchema = z.object({
  /** The methods the repository allows, in GitHub's order. */
  methods: z.array(z.enum(GITHUB_MERGE_METHODS)),
  preferred: z.enum(GITHUB_MERGE_METHODS),
  status: GithubMergeStatusSchema,
  /** An admin can merge a blocked or behind pull request anyway. */
  bypass: z.boolean(),
  /** The head commit the page shows; a merge of anything newer fails. */
  head: z.string(),
  /** Once merged: when, who merged it and the merge commit, as far as GitHub says. */
  merged: z.optional(
    z.object({
      at: z.optional(z.string()),
      by: z.optional(z.string()),
      commit: z.optional(z.string()),
    }),
  ),
  /** When it closed, merged or not. */
  closedAt: z.optional(z.string()),
});

export type GithubMerge = z.infer<typeof GithubMergeSchema>;

export const GithubPullDetailSchema = z.object({
  pull: GithubPullSchema,
  merge: GithubMergeSchema,
  reviewers: z.array(GithubReviewerSchema),
  /** The author's photo on GitHub's avatar host. */
  authorAvatar: z.optional(z.string()),
  /** Who gh is signed in as; GitHub doesn't let you approve your own pull request. */
  viewer: z.string(),
  body: z.string(),
  /** Whether the viewer can edit the title and description, as the author or with write access. */
  editable: z.boolean(),
  /** Whether the viewer can change labels, which takes triage access to the repository. */
  labelable: z.boolean(),
  checks: z.array(GithubCheckSchema),
  comments: z.array(GithubCommentSchema),
  threads: z.array(GithubThreadSchema),
  stack: z.optional(GithubStackSchema),
});

export type GithubPullDetail = z.infer<typeof GithubPullDetailSchema>;

export const GithubRunSchema = z.object({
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

/** A job's log, whole and by step; `truncated` when only its end fit. */
export const GithubJobLogSchema = z.object({
  text: z.string(),
  truncated: z.boolean(),
  sections: z.array(z.object({ step: z.string(), lines: z.array(z.string()) })),
});

export type GithubJobLog = z.infer<typeof GithubJobLogSchema>;

export const GITHUB_REPOSITORY = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;

/** OWNER and REPO apart; both are empty for anything that isn't OWNER/REPO. */
export const splitRepository = (repository: string) => {
  const [owner = '', name = '', ...rest] = repository.split('/');

  return rest.length ? { owner: '', name: '' } : { owner, name };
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

export const GithubCommentInputSchema = z.object({ body: writing(65_000, true) });

/** A pull request's new description, which can be emptied but not left out. */
export const GithubDescriptionInputSchema = z.object({
  body: z
    .string({ error: 'Write a description.' })
    .check(z.maxLength(65_000, { error: 'Write at most 65000 characters.' }), z.trim()),
});

const noControl = (value: string) => ![...value].some((char) => char.charCodeAt(0) < 32);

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

/** A review thread to resolve, by GitHub's id for it, which goes into the request as it is. */
export const GithubThreadResolveSchema = z.object({
  thread: z
    .string({ error: 'Pick a thread.' })
    .check(z.regex(/^[\w-]{1,100}$/, { error: 'Pick a thread.' })),
});

/** A GitHub user or organization login, which goes into a request as it is. */
export const GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

// Team slugs, which go into the request as they are too.
const TEAM = /^[A-Za-z0-9][\w.-]{0,99}$/;

/** Asks a person or team to review, again if they already have, or takes back an open request. */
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

export const GITHUB_REVIEW_EVENTS = ['COMMENT', 'APPROVE', 'REQUEST_CHANGES'] as const;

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
      body: writing(65_000, true),
    },
    { error: 'Pick a side of the diff.' },
  )
  .check(
    z.refine(({ start, end }) => start <= end, { error: 'A comment range starts before it ends.' }),
  );

/** A review the owner submits: inline comments plus an overall verdict, on the commit they saw. */
export const GithubReviewInputSchema = z
  .object({
    event: z.enum(GITHUB_REVIEW_EVENTS, { error: 'Choose Comment, Approve or Request changes.' }),
    head: headCommit('Reload the pull request and review again.'),
    comments: z
      .array(ReviewCommentSchema, { error: 'A review takes up to 100 inline comments.' })
      .check(z.maxLength(100, { error: 'A review takes up to 100 inline comments.' })),
    body: optionalWriting(65_000),
  })
  .check(
    // GitHub rejects an empty comment-only review, and asking for changes needs a reason.
    z.refine(
      ({ event, body, comments }) => event === 'APPROVE' || Boolean(body) || comments.length > 0,
      { error: 'Add a comment or an inline note to submit this review.' },
    ),
  );

export type GithubReviewInput = z.infer<typeof GithubReviewInputSchema>;

/** A changed file worth a human look, and why: what it is, how often it changes and its size. */
export type GithubHotSpot = {
  path: string;
  additions: number;
  deletions: number;
  /** Commits that touched it in the last six months, in the owner's checkout. */
  commits: number;
  reasons: string[];
};

/** What a chat about a pull request reads first: its riskiest files, then as much diff as fits. */
export type GithubPullReview = { hotSpots: GithubHotSpot[]; patch: string; truncated: boolean };

// gh's JSON for Actions runs, jobs and pull request checks. The server and the visor CLI read it
// the same way, so both parse it here.

const actionState = (node: Raw) => checkState(text(node.status), text(node.conclusion));

/** The fields `gh run list` and `gh run view` are asked for. */
export const ACTION_RUN_FIELDS =
  'databaseId,displayTitle,workflowName,status,conclusion,headBranch,event,url,createdAt,headSha,attempt';

/** One page of a run attempt's jobs, which is all Visor reads. */
export const ACTION_JOBS_LIMIT = 50;

/** The steps a job view shows; a job with more says so. */
export const ACTION_STEPS_LIMIT = 100;

const parseActionStep = (value: unknown) => {
  const step = record(value);

  return { number: step.number, name: step.name, state: actionState(step) };
};

/**
 * One job, from `gh run view --json jobs` or the REST jobs page (`rest`). Ids, URLs and heads stay
 * unknown, for the reader to hold to what it expects.
 */
export const parseActionJob = (value: unknown, rest: boolean) => {
  const job = record(value);

  return {
    id: rest ? job.id : job.databaseId,
    name: job.name,
    state: actionState(job),
    finished: job.status === 'completed',
    url: rest ? job.html_url : job.url,
    runId: job.run_id,
    attempt: job.run_attempt,
    head: job.head_sha,
    steps: Array.isArray(job.steps) ? job.steps.map(parseActionStep) : null,
    invalidSteps: job.steps !== undefined && job.steps !== null && !Array.isArray(job.steps),
  };
};

/** One run, with its jobs when `gh run view` was asked for them. */
export const parseActionRun = (value: unknown) => {
  const run = record(value);

  return {
    id: run.databaseId,
    title: text(run.displayTitle),
    workflow: text(run.workflowName),
    branch: run.headBranch,
    head: run.headSha,
    attempt: run.attempt,
    event: text(run.event),
    state: actionState(run),
    url: run.url,
    createdAt: text(run.createdAt),
    jobs: list(run.jobs).map((job) => parseActionJob(job, false)),
  };
};

export type ActionRun = ReturnType<typeof parseActionRun>;

export type ActionJob = ReturnType<typeof parseActionJob>;

/** A run as the GitHub view lists it, or nothing without an id. */
export const githubRun = (repository: string, run: ActionRun): GithubRun | undefined =>
  typeof run.id === 'number'
    ? {
        repository,
        id: run.id,
        title: run.title,
        workflow: run.workflow,
        branch: text(run.branch),
        event: run.event,
        state: run.state,
        url: text(run.url),
        createdAt: run.createdAt,
      }
    : undefined;

/** A job as the GitHub view lists it, or nothing without an id. */
export const githubJob = (job: ActionJob): GithubJob | undefined =>
  typeof job.id === 'number'
    ? {
        id: job.id,
        name: text(job.name),
        state: job.state,
        url: text(job.url) || undefined,
        steps: (job.steps ?? []).map((step) => ({ name: text(step.name), state: step.state })),
      }
    : undefined;

/**
 * One check in a pull request's status rollup: a status context, or a check run with the Actions
 * job its link names. gh's `--json statusCheckRollup` names a check run's workflow
 * `workflowName`; GraphQL nests it under the check suite.
 */
export const parseGithubCheck = (value: unknown): GithubCheck | undefined => {
  const node = record(value);

  if (typeof node.context === 'string')
    return {
      name: node.context,
      state: statusState(node.state),
      url: text(node.targetUrl) || undefined,
    };

  if (typeof node.name !== 'string') return undefined;

  const job = text(node.detailsUrl).match(/\/actions\/runs\/(\d+)\/job\/(\d+)/);

  const workflow =
    text(node.workflowName) ||
    text(record(record(record(node.checkSuite).workflowRun).workflow).name);

  return {
    name: node.name,
    workflow: workflow || undefined,
    state: checkState(text(node.status), text(node.conclusion)),
    url: text(node.detailsUrl) || undefined,
    ...(job ? { runId: Number(job[1]), jobId: Number(job[2]) } : {}),
  };
};

/** The REST jobs page for one run attempt; a page that doesn't add up throws. */
export const parseActionJobsPage = (value: unknown) => {
  const data = record(value);

  if (
    !Array.isArray(data.jobs) ||
    data.jobs.length > ACTION_JOBS_LIMIT ||
    typeof data.total_count !== 'number' ||
    !Number.isSafeInteger(data.total_count) ||
    data.total_count < data.jobs.length
  )
    throw new Error('Invalid GitHub jobs page.');

  return {
    jobs: data.jobs.map((job) => parseActionJob(job, true)),
    totalCount: data.total_count,
  };
};

// Check, workflow, run and branch names are the repository's own, like "🧑‍💻 Lint", so only control
// characters and bidirectional overrides are refused.
const strict = strictShape(
  () => new Error('GitHub returned metadata of the wrong shape.'),
  UNSAFE_NAME_CHARACTERS,
);

const commitId = (value: unknown) => {
  const id = strict.text(value, 64);

  if (!OBJECT_ID.test(id)) throw new Error('Invalid GitHub head identity.');

  return id;
};

export type PullCheck = { context: string; state: string; bucket: string; link?: ExternalLink };

/**
 * `gh pr checks --json name,state,bucket,workflow,link`, sorted, each with the Actions run its
 * link names. A check's own link is never trusted: only a verified Actions job gives one.
 */
export const parsePullChecks = (value: unknown) =>
  strict
    .list(value)
    .map((item) => {
      const raw = strict.record(item);
      const name = strict.text(raw.name, 200);
      const workflow = raw.workflow === null ? '' : strict.text(raw.workflow, 200);

      const run = /\/actions\/runs\/(\d+)\//.exec(
        typeof raw.link === 'string' ? raw.link : '',
      )?.[1];

      const check: PullCheck = {
        context: workflow ? `${workflow}/${name}` : name,
        state: strict.text(raw.state, 200),
        bucket: strict.text(raw.bucket, 200),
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

/** The fields `gh run list` is asked for when reading a pull request's runs. */
export const WORKFLOW_RUN_FIELDS =
  'databaseId,headSha,status,conclusion,name,url,attempt,workflowDatabaseId';

/** `gh run list` for one head of `repository`, oldest first; a run on another head throws. */
export const parseWorkflowRuns = (value: unknown, repository: string, head: string) =>
  strict
    .list(value, 100)
    .map((item): WorkflowRun => {
      const raw = strict.record(item);
      const runHead = commitId(raw.headSha);

      if (runHead !== head) throw new Error('GitHub returned workflow runs for a different head.');

      return {
        id: strict.positive(raw.databaseId),
        ...(raw.attempt !== undefined ? { attempt: strict.positive(raw.attempt) } : {}),
        ...(raw.workflowDatabaseId !== undefined
          ? { workflow: strict.positive(raw.workflowDatabaseId) }
          : {}),
        link: githubLink(raw.url, repository, { run: strict.positive(raw.databaseId) }),
        head: runHead,
        name: strict.text(raw.name, 200),
        status: strict.text(raw.status, 200),
        conclusion: raw.conclusion === null ? '' : strict.text(raw.conclusion, 200),
      };
    })
    .sort((a, b) => a.id - b.id);
