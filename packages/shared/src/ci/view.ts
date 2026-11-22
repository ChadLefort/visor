import * as z from 'zod/mini';

import { GithubCheckStateSchema } from '../github';
import { JIRA_BROWSE_PATH } from '../jira-panel';
import { CHAT_ID, isTaskKey, LOCAL_TASK_ID } from '../tasks/local-tasks';
import { isIsoInstant } from '../wire';
import { type ExternalLink, ExternalLinkSchema, plainText } from './external-links';

const identifier = plainText(200).check(z.minLength(1));
const positiveId = z.int().check(z.gt(0));
const isPositiveId = (value: number) => Number.isSafeInteger(value) && value > 0;

const isRepository = (value: string) =>
  /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value) &&
  value.split('/').every((part) => !part.startsWith('-') && part !== '.' && part !== '..');

const repositoryName = plainText(160).check(z.refine(isRepository));

const observedAt = plainText(32).check(z.refine(isIsoInstant));

const STATES = ['ready', 'empty', 'partial'] as const;

export const CiIdentitySchema = z.strictObject({
  ticketId: identifier,
  scopeId: identifier,
  attemptId: identifier,
  repo: repositoryName,
  pr: positiveId,
  head: plainText(64).check(z.regex(/^[a-f\d]{40}(?:[a-f\d]{24})?$/)),
  branch: plainText(200).check(z.minLength(1)),
});

export type CiIdentity = z.infer<typeof CiIdentitySchema>;

const uniqueBy =
  <T>(id: (value: T) => number) =>
  (values: T[]) =>
    new Set(values.map(id)).size === values.length;

export const CiStepSchema = z.strictObject({
  number: positiveId,
  name: plainText(300),
  state: GithubCheckStateSchema,
});

export type CiStep = z.infer<typeof CiStepSchema>;

export const CiJobSchema = z
  .strictObject({
    id: positiveId,
    name: plainText(300),
    state: GithubCheckStateSchema,
    finished: z.boolean(),
    link: ExternalLinkSchema,
    steps: z.nullable(
      z
        .array(CiStepSchema)
        .check(z.maxLength(100), z.refine(uniqueBy((step: CiStep) => step.number))),
    ),
    stepsTruncated: z.boolean(),
  })
  .check(z.refine((job) => job.steps !== null || !job.stepsTruncated));

export type CiJob = z.infer<typeof CiJobSchema>;

export const CiRunSchema = z.strictObject({
  id: positiveId,
  attempt: z.nullable(positiveId),
  name: plainText(200),
  state: GithubCheckStateSchema,
  finished: z.boolean(),
  link: ExternalLinkSchema,
});

export type CiRun = z.infer<typeof CiRunSchema>;

export const CiCheckSchema = z.strictObject({
  context: plainText(401),
  state: plainText(200),
  bucket: plainText(200),
  link: ExternalLinkSchema.check(z.refine((link) => link.state === 'unavailable')),
  logs: z.literal('unavailable'),
});

// These are observations only. The owned durable CI watch remains the acceptance authority.
export const CiViewSchema = z
  .strictObject({
    identity: CiIdentitySchema,
    observedAt,
    state: z.enum(STATES),
    runs: z.array(CiRunSchema).check(z.maxLength(100), z.refine(uniqueBy((run: CiRun) => run.id))),
    checks: z.array(CiCheckSchema).check(z.maxLength(500)),
    runsTruncated: z.boolean(),
    pullRequestLink: ExternalLinkSchema,
    repositoryLink: ExternalLinkSchema,
  })
  .check(
    z.refine(
      (view) =>
        (!view.runsTruncated || (view.state === 'partial' && view.runs.length === 100)) &&
        (view.state !== 'empty' || (!view.runs.length && !view.checks.length)),
    ),
  );

export type CiView = z.infer<typeof CiViewSchema>;

export const CiJobsViewSchema = z
  .strictObject({
    identity: CiIdentitySchema,
    observedAt,
    runId: positiveId,
    attempt: positiveId,
    state: z.enum(STATES),
    jobs: z.array(CiJobSchema).check(z.maxLength(50), z.refine(uniqueBy((job: CiJob) => job.id))),
    jobsTruncated: z.boolean(),
  })
  .check(
    z.refine(
      (view) =>
        (!(
          view.jobsTruncated || view.jobs.some((job) => job.stepsTruncated || job.steps === null)
        ) ||
          view.state === 'partial') &&
        (view.state !== 'empty' || !view.jobs.length),
    ),
  );

export type CiJobsView = z.infer<typeof CiJobsViewSchema>;

const LOG_COMMON = {
  identity: CiIdentitySchema,
  observedAt,
  runId: positiveId,
  jobId: positiveId,
  attempt: positiveId,
  link: ExternalLinkSchema,
};

/** The most of a job's log either checks view gets; a longer log keeps its end. */
export const CI_LOG_MAX_BYTES = 8 * 1024 * 1024;

// Byte-order marks stay: like gh's, they start each step's section in the log.
const logText = z.string().check(
  z.refine((value) => new TextEncoder().encode(value).byteLength <= CI_LOG_MAX_BYTES),
  z.refine((value) => !/[\p{Cc}\p{Cf}]/u.test(value.replace(/[\n\t\uFEFF]/g, ''))),
);

export const CiLogViewSchema = z.discriminatedUnion('state', [
  z.strictObject({
    ...LOG_COMMON,
    state: z.literal('available'),
    text: logText,
    truncated: z.boolean(),
  }),
  z.strictObject({
    ...LOG_COMMON,
    state: z.literal('unavailable'),
    reason: plainText().check(z.minLength(1)),
  }),
]);

export type CiLogView = z.infer<typeof CiLogViewSchema>;

export const TicketExternalLinksSchema = z.strictObject({
  ticketId: identifier.check(z.refine(isTaskKey)),
  identity: z.nullable(CiIdentitySchema),
  jira: ExternalLinkSchema,
  github: ExternalLinkSchema,
  repository: ExternalLinkSchema,
  ci: z.optional(z.array(ExternalLinkSchema).check(z.maxLength(100))),
  /** A chat's Jira tickets' pages, by key. */
  linkedJira: z.optional(z.record(z.string(), ExternalLinkSchema)),
});

export type TicketExternalLinks = z.infer<typeof TicketExternalLinksSchema>;

/** Whether a link is unavailable or points at one of `paths` in `repo` on GitHub. */
const onGithub = (link: ExternalLink, repo: string, paths: string[]) => {
  if (link.state === 'unavailable') return true;

  const url = new URL(link.url);

  return (
    url.hostname === 'github.com' &&
    paths.some((path) => url.pathname.toLowerCase() === `/${repo}${path}`.toLowerCase())
  );
};

const sameIdentity = (value: CiIdentity, expected: CiIdentity) =>
  value.ticketId === expected.ticketId &&
  value.scopeId === expected.scopeId &&
  value.attemptId === expected.attemptId &&
  value.repo === expected.repo &&
  value.pr === expected.pr &&
  value.head === expected.head &&
  value.branch === expected.branch;

const jobPaths = (runId: number, jobId: number) => [
  `/actions/runs/${runId}/job/${jobId}`,
  `/runs/${runId}/jobs/${jobId}`,
];

/** A ticket's CI view, bound to the ticket and to its own pull request's repository. */
export const ciViewSchema = (ticketKey: string) =>
  CiViewSchema.check(
    z.refine(
      ({ identity, runs, pullRequestLink, repositoryLink }) =>
        identity.ticketId === ticketKey &&
        runs.every((run) => onGithub(run.link, identity.repo, [`/actions/runs/${run.id}`])) &&
        onGithub(pullRequestLink, identity.repo, [`/pull/${identity.pr}`]) &&
        onGithub(repositoryLink, identity.repo, ['']),
    ),
  );

/** A run's jobs, bound to the identity, run and attempt they were asked for. */
export const ciJobsViewSchema = (expected: CiIdentity, runId: number, attempt?: number | null) =>
  CiJobsViewSchema.check(
    z.refine(
      (view) =>
        isPositiveId(runId) &&
        sameIdentity(view.identity, expected) &&
        view.runId === runId &&
        (attempt === undefined || attempt === null || view.attempt === attempt) &&
        view.jobs.every((job) => onGithub(job.link, expected.repo, jobPaths(runId, job.id))),
    ),
  );

/** A job's log, bound to the identity, run, job and attempt it was asked for. */
export const ciLogViewSchema = (
  expected: CiIdentity,
  runId: number,
  jobId: number,
  attempt: number,
) =>
  CiLogViewSchema.check(
    z.refine(
      (view) =>
        isPositiveId(runId) &&
        isPositiveId(jobId) &&
        isPositiveId(attempt) &&
        sameIdentity(view.identity, expected) &&
        view.runId === runId &&
        view.jobId === jobId &&
        view.attempt === attempt &&
        onGithub(view.link, expected.repo, jobPaths(runId, jobId)),
    ),
  );

// A ticket links to its own Jira page; a chat links to whichever ticket its agent linked.
const jiraPathMatches = (ticketId: string, path: string) =>
  CHAT_ID.test(ticketId)
    ? JIRA_BROWSE_PATH.exec(path)?.[0] === path
    : path === `/browse/${ticketId}`;

const ciRunLink = (link: ExternalLink, repo: string) => {
  if (link.state !== 'available') return false;

  const runId = new URL(link.url).pathname.split('/').at(-1) ?? '';

  return (
    /^[1-9]\d*$/.test(runId) &&
    isPositiveId(Number(runId)) &&
    onGithub(link, repo, [`/actions/runs/${runId}`])
  );
};

// Before a pull request is bound, the links stand on their own: the repository, and the pull
// request and its CI runs once there is one.
const linksWithoutIdentity = ({ github, repository, ci }: TicketExternalLinks) => {
  if (github.state === 'unavailable') {
    if (ci !== undefined) return false;

    if (repository.state === 'unavailable') return true;

    const repo = new URL(repository.url).pathname.slice(1);

    return z.validate(repositoryName, repo) && onGithub(repository, repo, ['']);
  }

  const url = new URL(github.url);
  const match = url.pathname.match(/^\/([^/]+\/[^/]+)\/pull\/([1-9]\d*)$/);
  const repo = match?.[1];

  if (
    url.hostname !== 'github.com' ||
    repo === undefined ||
    !z.validate(repositoryName, repo) ||
    !isPositiveId(Number(match?.[2]))
  )
    return false;

  return (
    onGithub(repository, repo, ['']) &&
    (ci === undefined || ci.every((link) => ciRunLink(link, repo)))
  );
};

const linksMatch = (links: TicketExternalLinks, ticketKey?: string) => {
  if (ticketKey !== undefined && links.ticketId !== ticketKey) return false;

  if (
    links.jira.state === 'available' &&
    (LOCAL_TASK_ID.test(links.ticketId) ||
      !jiraPathMatches(links.ticketId, new URL(links.jira.url).pathname))
  )
    return false;

  const { identity } = links;

  if (identity === null) return linksWithoutIdentity(links);

  return (
    identity.ticketId === links.ticketId &&
    onGithub(links.github, identity.repo, [`/pull/${identity.pr}`]) &&
    onGithub(links.repository, identity.repo, ['']) &&
    links.ci === undefined
  );
};

/** A ticket's links out, bound to the ticket when `ticketKey` is given. */
export const ticketExternalLinksSchema = (ticketKey?: string) =>
  TicketExternalLinksSchema.check(z.refine((links) => linksMatch(links, ticketKey)));
