import { logSections } from '@visor/shared/ci/log';
import {
  GITHUB_MERGEABLE,
  GITHUB_PULL_STATES,
  GITHUB_REPOSITORY,
  GITHUB_REVIEW_DECISIONS,
  GITHUB_REVIEW_STATES,
  type GithubComment,
  githubJob,
  type GithubJobLog,
  type GithubLabel,
  type GithubLabelChange,
  type GithubMerge,
  type GithubMergeInput,
  type GithubMergeMethod,
  type GithubMergeResult,
  type GithubPull,
  type GithubPullDetail,
  type GithubPulls,
  type GithubPullsQuery,
  type GithubRerunInput,
  type GithubReviewer,
  type GithubReviewerCandidate,
  type GithubReviewerChange,
  type GithubReviewInput,
  type GithubRun,
  githubRun,
  type GithubRunDetail,
  type GithubStack,
  type GithubStackPlace,
  parseGithubCheck,
  splitRepository,
  statusState,
  uniquePulls,
} from '@visor/shared/github';
import { withStage } from '@visor/shared/github-stage';
import { githubImageUrl } from '@visor/shared/images/github-images';
import { count, list, type Raw, record, text } from '@visor/shared/json-shape';
import { WorkflowControlError } from '@visor/shared/responses';
import type { GithubRepositories } from '@visor/shared/settings';
import { LRUCache } from 'lru-cache';

import { createPromiseCache, memoPromise } from '@/server/cache/promises';

import { readActionRun, readActionRuns } from './actions';
import { cleanJobLog, type GhCommand, runGh } from './commands';
import {
  failureMessage,
  type FailureWording,
  GITHUB_CHANGE_FAILED,
  GITHUB_READ_FAILED,
  GithubFailure,
  githubReason,
} from './failures';
import { githubImageSources } from './image-sources';
import { fetchGithubImage } from './images';
import { createGithubFetch, type GithubFetch, readJobLog as readRestJobLog } from './rest';

// gh errors can echo request details, so callers learn only what kind of failure it was, and for an
// unrecognised one GitHub's own short reason.
export class GithubError extends Error {}

const githubError = (error: unknown, wording: FailureWording = {}) => {
  if (error instanceof GithubFailure)
    return new GithubError(failureMessage(error, wording), { cause: error });

  // A change's failure may hold what was sent, so only a read's goes to the log.
  return wording.change
    ? new GithubError(GITHUB_CHANGE_FAILED)
    : new GithubError(GITHUB_READ_FAILED, { cause: error });
};

const optional = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

const PULL_FIELDS = `number title url state isDraft updatedAt headRefName headRefOid baseRefName additions deletions
  reviewDecision mergeable author { login } repository { nameWithOwner }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
  labels(first: 20) { nodes { name color description } }
  stackEntry { position stack { number size } }`;

const parseLabel = (node: Raw): GithubLabel[] => {
  const name = text(node.name);
  const color = text(node.color);
  const description = text(node.description);

  if (!name) return [];

  return [
    {
      name,
      ...(/^[0-9a-f]{6}$/i.test(color) ? { color: color.toLowerCase() } : {}),
      ...(description ? { description } : {}),
    },
  ];
};

const stackPlace = (node: Raw): GithubStackPlace | undefined => {
  const entry = record(node.stackEntry);
  const stack = record(entry.stack);

  return typeof entry.position === 'number' &&
    typeof stack.number === 'number' &&
    typeof stack.size === 'number'
    ? { number: stack.number, position: entry.position, size: stack.size }
    : undefined;
};

const authorLogin = (node: Raw) => text(record(node.author).login) || 'ghost';

const parsePull = (node: Raw): GithubPull | undefined => {
  const repository = text(record(node.repository).nameWithOwner);

  if (!GITHUB_REPOSITORY.test(repository) || typeof node.number !== 'number') return undefined;

  const commit = record(record(list(record(node.commits).nodes)[0]).commit);
  const stack = stackPlace(node);
  const head = text(node.headRefOid);

  return withStage({
    repository,
    number: node.number,
    title: text(node.title),
    url: text(node.url),
    author: authorLogin(node),
    draft: node.isDraft === true,
    state: GITHUB_PULL_STATES[text(node.state)] ?? 'open',
    branch: text(node.headRefName),
    base: text(node.baseRefName),
    additions: count(node.additions),
    deletions: count(node.deletions),
    review: GITHUB_REVIEW_DECISIONS[text(node.reviewDecision)] ?? 'none',
    mergeable: GITHUB_MERGEABLE[text(node.mergeable)] ?? 'unknown',
    checks: statusState(record(commit.statusCheckRollup).state),
    labels: list(record(node.labels).nodes).flatMap(parseLabel),
    updatedAt: text(node.updatedAt),
    ...(head ? { head } : {}),
    ...(stack ? { stack } : {}),
  });
};

// The whole stack, listed from the base branch up.
const parseStack = (node: Raw): GithubStack | undefined => {
  const stack = record(node.stack);

  if (typeof stack.number !== 'number') return undefined;

  const pulls = list(record(stack.entries).nodes).flatMap((entry) => {
    const pull = record(entry.pullRequest);

    return typeof entry.position === 'number' && typeof pull.number === 'number'
      ? [
          withStage({
            number: pull.number,
            title: text(pull.title),
            branch: text(pull.headRefName),
            state: GITHUB_PULL_STATES[text(pull.state)] ?? ('open' as const),
            draft: pull.isDraft === true,
            position: entry.position,
            status: MERGE_STATES[text(pull.mergeStateStatus)] ?? ('unknown' as const),
          }),
        ]
      : [];
  });

  return {
    number: stack.number,
    base: text(stack.baseRefName),
    pulls: pulls.sort((a, b) => a.position - b.position),
  };
};

// The pulls and runs views poll together, so they share one read of the owner's pull requests.
const AUTHORED_FRESH = 15_000;

// Photos only from GitHub's avatar host, which the app serves through its own route.
const AVATAR_HOST = 'https://avatars.githubusercontent.com/';

const avatarOf = (who: Raw) => {
  const avatar = text(who.avatarUrl);

  return avatar.startsWith(AVATAR_HOST) ? { avatar } : {};
};

// Whose words an unattended agent may act on: people with a place in the repository, not anyone
// who can comment on a public one.
const COLLABORATORS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

const WORKFLOW_AUTHORS = new Set(['github-actions', 'github-actions[bot]']);

const parseComment = (node: Raw, review?: GithubComment['review']): GithubComment => {
  const author = authorLogin(node);
  const body = text(node.body);

  return {
    author,
    ...avatarOf(record(node.author)),
    body,
    createdAt: text(node.createdAt ?? node.submittedAt),
    ...(review ? { review } : {}),
    ...(COLLABORATORS.has(text(node.authorAssociation)) ? { collaborator: true } : {}),
    ...(WORKFLOW_AUTHORS.has(author) && body.trim() ? { collapsed: true } : {}),
  };
};

const read = async (command: GhCommand, args: string[], signal?: AbortSignal, subject?: string) => {
  try {
    return JSON.parse(await command(args, { signal })) as unknown;
  } catch (error) {
    throw githubError(error, { subject });
  }
};

const graphql = async (
  command: GhCommand,
  query: string,
  variables: Record<string, string | number>,
  signal?: AbortSignal,
) =>
  record(
    record(
      await read(
        command,
        [
          'api',
          'graphql',
          '-f',
          `query=${query}`,
          ...Object.entries(variables).flatMap(([name, value]) => [
            typeof value === 'number' ? '-F' : '-f',
            `${name}=${value}`,
          ]),
        ],
        signal,
      ),
    ).data,
  );

// The owner's own pull requests come straight from their account, never from search.
const readAuthored = async (command: GhCommand, state: GithubPullsQuery['state']) => {
  const data = await graphql(
    command,
    `query {
        viewer { login pullRequests(states: ${state.toUpperCase()}, first: 50, orderBy: { field: UPDATED_AT, direction: DESC }) {
          nodes { ${PULL_FIELDS} repository { isArchived } }
        } }
      }`,
    {},
  );

  const viewer = record(data.viewer);

  return {
    login: text(viewer.login),
    authored: list(record(viewer.pullRequests).nodes)
      .filter((node) => record(node.repository).isArchived !== true)
      .flatMap((node) => parsePull(node) ?? [])
      .filter((pull) => pull.state === state),
  };
};

const needsViewerReview = (node: Raw, login: string) => {
  if (!login) return true;

  const requested = list(record(node.reviewRequests).nodes).some(
    (request) =>
      text(record(request.requestedReviewer).login).toLowerCase() === login.toLowerCase(),
  );

  // An explicit request overrides an earlier approval, but a new commit alone does not.
  if (requested) return true;

  return !list(record(node.latestOpinionatedReviews).nodes).some(
    (review) =>
      text(record(review.author).login).toLowerCase() === login.toLowerCase() &&
      review.state === 'APPROVED',
  );
};

const needsDismissedReview = (node: Raw, login: string) => {
  if (!login || node.reviewDecision !== 'REVIEW_REQUIRED' || !needsViewerReview(node, login)) {
    return false;
  }

  const latest = list(record(node.reviews).nodes)
    .filter((review) => text(record(review.author).login).toLowerCase() === login.toLowerCase())
    .at(-1);

  return latest?.state === 'DISMISSED';
};

// Review requests only come from search.
const readReviewRequests = async (command: GhCommand, signal?: AbortSignal) => {
  const data = await graphql(
    command,
    `query {
        viewer { login }
        search(query: "is:pr is:open draft:false archived:false review-requested:@me sort:updated-desc", type: ISSUE, first: 40) {
          nodes { ... on PullRequest {
            ${PULL_FIELDS}
            latestOpinionatedReviews(first: 100) { nodes { author { login } state } }
            reviewRequests(first: 100) { nodes { requestedReviewer { ... on User { login } } } }
          } }
        }
        reviewed: search(query: "is:pr is:open draft:false archived:false reviewed-by:@me review:required sort:updated-desc", type: ISSUE, first: 40) {
          nodes { ... on PullRequest {
            ${PULL_FIELDS}
            latestOpinionatedReviews(first: 100) { nodes { author { login } state } }
            reviews(last: 100, states: [APPROVED, CHANGES_REQUESTED, DISMISSED]) {
              nodes { author { login } state }
            }
          } }
        }
      }`,
    {},
    signal,
  );

  const login = text(record(data.viewer).login);
  const nodes = list(record(data.search).nodes);

  const dismissed = list(record(data.reviewed).nodes).filter((node) =>
    needsDismissedReview(node, login),
  );

  const pulls = [...nodes.filter((node) => needsViewerReview(node, login)), ...dismissed]
    .flatMap((node) => parsePull(node) ?? [])
    // One already approved needs nothing more from the owner; All PRs still lists it.
    .filter((pull) => pull.state === 'open' && !pull.draft && pull.review !== 'approved');

  return { requested: nodes.length, pulls: uniquePulls(pulls) };
};

const SEARCH_ATTEMPTS = 3;

// Pull requests that name a Jira ticket in their title or branch, in the owner's account and
// organizations. Search also matches the key in a description that mentions another ticket's
// pull request, so the results are narrowed to the ones named after it.
const readTicketPulls = async (
  command: GhCommand,
  key: string,
  owners: { login: string; organizations: string[] },
  signal?: AbortSignal,
) => {
  const pulls = await searchPulls(command, `"${key}"`, owners, signal);
  const named = new RegExp(`\\b${key}\\b`);

  return pulls.filter((pull) => named.test(pull.title) || named.test(pull.branch));
};

// Pull requests matching what's typed into the command palette, open or closed, in the owner's
// account and organizations.
const searchPulls = async (
  command: GhCommand,
  query: string,
  owners: { login: string; organizations: string[] },
  signal?: AbortSignal,
) => {
  const scope = [`user:${owners.login}`, ...owners.organizations.map((name) => `org:${name}`)];

  const data = await graphql(
    command,
    `query($q: String!) {
        search(query: $q, type: ISSUE, first: 20) {
          nodes { ... on PullRequest { ${PULL_FIELDS} } }
        }
      }`,
    { q: `${query} is:pr archived:false sort:updated-desc ${scope.join(' ')}` },
    signal,
  );

  return list(record(data.search).nodes).flatMap((node) => parsePull(node) ?? []);
};

// A push that moves or drops the commented line leaves GitHub only the line it was first left on,
// so an outdated thread keeps that one and stays in the conversation.
const lineOf = (current: unknown, original: unknown) => {
  if (typeof current === 'number') return current;

  return typeof original === 'number' ? original : undefined;
};

const parseThreads = (node: Raw) =>
  list(record(node.reviewThreads).nodes).flatMap((thread) => {
    const line = lineOf(thread.line, thread.originalLine);
    const startLine = lineOf(thread.startLine, thread.originalStartLine);

    return line !== undefined && text(thread.path)
      ? [
          {
            id: text(thread.id),
            path: text(thread.path),
            side: thread.diffSide === 'LEFT' ? ('old' as const) : ('new' as const),
            line,
            ...(startLine !== undefined ? { startLine } : {}),
            resolved: thread.isResolved === true,
            outdated: thread.isOutdated === true,
            resolvable:
              Boolean(text(thread.id)) &&
              thread.isResolved !== true &&
              thread.viewerCanResolve === true,
            comments: list(record(thread.comments).nodes).map((item) => parseComment(item)),
          },
        ]
      : [];
  });

const parseDetailComments = (node: Raw) => {
  const reviews = list(record(node.reviews).nodes)
    // An empty approval says nothing beyond the state the header already shows.
    .filter(
      (review) =>
        text(review.body) || review.state === 'CHANGES_REQUESTED' || review.state === 'APPROVED',
    )
    .map((review) => parseComment(review, GITHUB_REVIEW_STATES[text(review.state)]));

  return [...list(record(node.comments).nodes).map((item) => parseComment(item)), ...reviews].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt),
  );
};

// Who's asked to review and where each one stands. A request still open wins over an older review,
// as GitHub shows it once a reviewer is asked again; a team counts by its name.
const parseReviewers = (node: Raw): GithubReviewer[] => {
  const requested = list(record(node.reviewRequests).nodes).flatMap((request) => {
    const who = record(request.requestedReviewer);
    const login = text(who.login) || text(who.name);
    const team = text(who.slug);

    return login
      ? [
          {
            login,
            ...avatarOf(who),
            state: 'requested' as const,
            ...(team ? { team } : {}),
          },
        ]
      : [];
  });

  const asked = new Set(requested.map((reviewer) => reviewer.login));

  const reviewed = list(record(node.latestReviews).nodes).flatMap((review) => {
    const author = record(review.author);
    const login = text(author.login);
    const state = GITHUB_REVIEW_STATES[text(review.state)];

    return login && state && !asked.has(login) ? [{ login, ...avatarOf(author), state }] : [];
  });

  return [...requested, ...reviewed];
};

const MERGE_STATES: Record<string, GithubMerge['status']> = {
  CLEAN: 'clean',
  HAS_HOOKS: 'clean',
  UNSTABLE: 'unstable',
  BLOCKED: 'blocked',
  BEHIND: 'behind',
  DIRTY: 'conflicting',
  DRAFT: 'draft',
};

const MERGE_ALLOWED: [GithubMergeMethod, string][] = [
  ['MERGE', 'mergeCommitAllowed'],
  ['SQUASH', 'squashMergeAllowed'],
  ['REBASE', 'rebaseMergeAllowed'],
];

const parseMerged = (node: Raw): GithubMerge['merged'] => ({
  at: optional(node.mergedAt),
  by: optional(record(node.mergedBy).login),
  commit: optional(record(node.mergeCommit).oid),
});

const parseMerge = (repository: Raw, node: Raw): GithubMerge => {
  const methods = MERGE_ALLOWED.flatMap(([method, field]) =>
    repository[field] === true ? [method] : [],
  );

  const usual = methods.find((method) => method === text(repository.viewerDefaultMergeMethod));

  return {
    methods,
    preferred: usual ?? methods[0] ?? 'MERGE',
    status: MERGE_STATES[text(node.mergeStateStatus)] ?? 'unknown',
    bypass: node.viewerCanMergeAsAdmin === true,
    head: text(node.headRefOid),
    ...(text(node.state) === 'MERGED' ? { merged: parseMerged(node) } : {}),
    closedAt: optional(node.closedAt),
  };
};

// Labels take triage access; an author without it can edit their pull request but not its labels.
const LABEL_PERMISSIONS = new Set(['ADMIN', 'MAINTAIN', 'WRITE', 'TRIAGE']);

const pullImageSources = (node: Raw) => {
  const bodies = [
    node,
    ...list(record(node.comments).nodes),
    ...list(record(node.reviews).nodes),
    ...list(record(node.reviewThreads).nodes).flatMap((thread) =>
      list(record(thread.comments).nodes),
    ),
  ];

  return new Map(
    bodies.flatMap((body) => [...githubImageSources(text(body.body), text(body.bodyHTML))]),
  );
};

const PULL_DETAIL_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
        viewer { login }
        repository(owner: $owner, name: $name) {
          mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed viewerDefaultMergeMethod
          viewerPermission
          pullRequest(number: $number) {
          ${PULL_FIELDS} body bodyHTML viewerCanUpdate mergeStateStatus viewerCanMergeAsAdmin
          mergedAt mergedBy { login } mergeCommit { oid } closedAt
          author { avatarUrl }
          stack { number baseRefName entries(first: 50) { nodes {
            position pullRequest { number title state isDraft headRefName mergeStateStatus }
          } } }
          reviewThreads(first: 100) { nodes {
            id path line startLine originalLine originalStartLine diffSide isResolved isOutdated
            viewerCanResolve
            comments(first: 30) { nodes { author { login avatarUrl } authorAssociation body bodyHTML createdAt } }
          } }
          comments(last: 50) { nodes { author { login avatarUrl } authorAssociation body bodyHTML createdAt } }
          reviews(last: 30) { nodes { author { login avatarUrl } authorAssociation body bodyHTML state submittedAt } }
          reviewRequests(first: 20) { nodes { requestedReviewer {
            ... on User { login avatarUrl } ... on Bot { login avatarUrl }
            ... on Mannequin { login avatarUrl } ... on Team { name slug avatarUrl }
          } } }
          latestReviews(first: 30) { nodes { author { login avatarUrl } state } }
          checks: commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes {
            ... on CheckRun { name status conclusion detailsUrl checkSuite { workflowRun { workflow { name } } } }
            ... on StatusContext { context state targetUrl }
          } } } } } }
        } }
      }`;

const IMAGE_SOURCES_MS = 60_000;

const readPull = async (
  command: GhCommand,
  repository: string,
  number: number,
  signal?: AbortSignal,
) => {
  const { owner, name } = splitRepository(repository);

  const data = await graphql(command, PULL_DETAIL_QUERY, { owner, name, number }, signal);

  const repositoryNode = record(data.repository);
  const node = record(repositoryNode.pullRequest);
  const pull = parsePull(node);

  // GitHub answers a pull request or repository that isn't there, or the account can't see, with null.
  if (!repositoryNode.pullRequest) throw githubError(new GithubFailure('not-found'));

  if (
    !pull ||
    pull.number !== number ||
    pull.repository.toLowerCase() !== repository.toLowerCase()
  ) {
    throw new GithubError(GITHUB_READ_FAILED);
  }

  const rollup = record(
    record(record(list(record(node.checks).nodes)[0]).commit).statusCheckRollup,
  );

  const comments = parseDetailComments(node);
  const { avatar: authorAvatar } = avatarOf(record(node.author));
  const stack = parseStack(node);

  const detail: GithubPullDetail = {
    pull,
    merge: parseMerge(repositoryNode, node),
    reviewers: parseReviewers(node),
    ...(authorAvatar ? { authorAvatar } : {}),
    viewer: text(record(data.viewer).login),
    body: text(node.body),
    editable: node.viewerCanUpdate === true,
    labelable: LABEL_PERMISSIONS.has(text(repositoryNode.viewerPermission)),
    threads: parseThreads(node),
    checks: list(record(rollup.contexts).nodes).flatMap((check) => parseGithubCheck(check) ?? []),
    comments,
    ...(stack ? { stack } : {}),
  };

  return { detail, images: pullImageSources(node) };
};

// Runs the owner triggered in the repositories they have open pull requests in.
const readRuns = async (
  command: GhCommand,
  { login, authored }: Pick<GithubPulls, 'login' | 'authored'>,
  signal?: AbortSignal,
): Promise<GithubRun[]> => {
  const repositories = [...new Set(authored.map((pull) => pull.repository))].slice(0, 8);

  const runs = await Promise.all(
    repositories.map(async (repository) =>
      (
        await readActionRuns((args) => read(command, args, signal, 'run'), repository, [
          ...(login ? ['--user', login] : []),
          '--limit',
          '15',
        ])
      ).flatMap((run) => githubRun(repository, run) ?? []),
    ),
  );

  return runs.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
};

const readRun = async (
  command: GhCommand,
  repository: string,
  id: number,
  signal?: AbortSignal,
): Promise<GithubRunDetail> => {
  const observed = await readActionRun(
    (args) => read(command, args, signal, 'run'),
    repository,
    id,
    true,
  );

  const run = githubRun(repository, observed);

  if (!run) throw new GithubError(GITHUB_READ_FAILED);

  return {
    run,
    jobs: observed.jobs.flatMap((job) => githubJob(job) ?? []),
  };
};

const readPullDiff = async (
  command: GhCommand,
  repository: string,
  number: number,
  signal?: AbortSignal,
) => {
  try {
    return {
      patch: await command(['pr', 'diff', String(number), '--repo', repository], { signal }),
    };
  } catch (error) {
    throw githubError(error);
  }
};

// The owner's own comments, descriptions, reviews, merges and re-runs; the agent never calls these.
const write = async (command: GhCommand, args: string[], input?: string) => {
  try {
    await command(args, { input });
  } catch (error) {
    throw githubError(error, { change: true });
  }
};

const comment = (command: GhCommand, repository: string, number: number, body: string) =>
  write(command, ['pr', 'comment', String(number), '--repo', repository, '--body', body]);

const ready = async (command: GhCommand, repository: string, number: number, draft = false) => {
  const { owner, name } = splitRepository(repository);

  const data = await graphql(
    command,
    `
      query ($owner: String!, $name: String!, $number: Int!) {
        repository(owner: $owner, name: $name) {
          pullRequest(number: $number) {
            state
            isDraft
            viewerCanUpdate
          }
        }
      }
    `,
    { owner, name, number },
  );

  const pull = record(record(data.repository).pullRequest);

  if (pull.viewerCanUpdate !== true || pull.state !== 'OPEN' || pull.isDraft !== !draft) {
    throw new WorkflowControlError(
      'stale',
      draft
        ? 'Only an editable open non-draft pull request can be converted to draft. Refresh the pull request.'
        : 'Only an editable open draft can be marked ready for review. Refresh the pull request.',
    );
  }

  await write(command, [
    'pr',
    'ready',
    String(number),
    '--repo',
    repository,
    ...(draft ? ['--undo'] : []),
  ]);
};

// A thread's id names it anywhere on GitHub, so it's checked to be this pull request's, and still
// open to the viewer, before it's resolved.
const resolveThread = async (
  command: GhCommand,
  repository: string,
  number: number,
  thread: string,
) => {
  const data = await graphql(
    command,
    `
      query ($id: ID!) {
        node(id: $id) {
          ... on PullRequestReviewThread {
            isResolved
            viewerCanResolve
            pullRequest {
              number
              repository {
                nameWithOwner
              }
            }
          }
        }
      }
    `,
    { id: thread },
  );

  const node = record(data.node);
  const pull = record(node.pullRequest);
  const owner = text(record(pull.repository).nameWithOwner);

  if (
    pull.number !== number ||
    owner.toLowerCase() !== repository.toLowerCase() ||
    node.isResolved === true ||
    node.viewerCanResolve !== true
  ) {
    throw new WorkflowControlError(
      'stale',
      'Only an open thread on this pull request can be resolved. Refresh the pull request.',
    );
  }

  await write(command, [
    'api',
    'graphql',
    '-f',
    'query=mutation ($id: ID!) { resolveReviewThread(input: { threadId: $id }) { thread { isResolved } } }',
    '-f',
    `id=${thread}`,
  ]);
};

// Closing leaves the branch alone. GitHub refuses to close or reopen a merged pull request, and to
// reopen one whose branch is gone.
const setState = (
  command: GhCommand,
  repository: string,
  number: number,
  state: 'open' | 'closed',
) =>
  write(
    command,
    ['api', '--method', 'PATCH', `repos/${repository}/pulls/${number}`, '--input', '-'],
    JSON.stringify({ state }),
  );

const describe = (command: GhCommand, repository: string, number: number, body: string) =>
  write(
    command,
    ['api', '--method', 'PATCH', `repos/${repository}/pulls/${number}`, '--input', '-'],
    JSON.stringify({ body }),
  );

const review = (command: GhCommand, repository: string, number: number, input: GithubReviewInput) =>
  write(
    command,
    ['api', '--method', 'POST', `repos/${repository}/pulls/${number}/reviews`, '--input', '-'],
    // Pinned to the commit the owner saw, so a push since doesn't get approved or move the comments.
    JSON.stringify({
      event: input.event,
      commit_id: input.head,
      ...(input.body ? { body: input.body } : {}),
      comments: input.comments.map((item) => ({
        path: item.path,
        body: item.body,
        side: item.side === 'old' ? 'LEFT' : 'RIGHT',
        line: item.end,
        ...(item.start < item.end
          ? {
              start_line: item.start,
              start_side: item.side === 'old' ? 'LEFT' : 'RIGHT',
            }
          : {}),
      })),
    }),
  );

// How long a merge is watched before the page is left to catch up, and how often it's asked after.
const MERGE_WAIT_MS = 60_000;
const MERGE_POLL_MS = 1_000;

const mergeAnswer = (value: unknown) => {
  const answer = record(value);
  const details = record(answer.details);

  return { status: text(answer.status), uuid: text(details.uuid), message: text(details.message) };
};

// Through the API rather than `gh pr merge`, which can touch a local checkout. The asynchronous
// merge is the one GitHub takes for a stack, and merges the open pull requests below this one with
// it. GitHub refuses it if the head moved past the commit the owner saw, and checks its rules only
// once it runs, so Visor waits a while to tell the owner how it went.
const merge = async (
  command: GhCommand,
  repository: string,
  number: number,
  input: GithubMergeInput,
): Promise<GithubMergeResult> => {
  const path = `repos/${repository}/pulls/${number}/merge-async`;
  let answer;

  try {
    answer = mergeAnswer(
      JSON.parse(
        await command(['api', '--method', 'PUT', path, '--input', '-'], {
          input: JSON.stringify({
            merge_method: input.method.toLowerCase(),
            merge_action: 'direct_merge',
            sha: input.head,
            ...(input.bypass ? { bypass_rules: true } : {}),
          }),
        }),
      ),
    );
  } catch (error) {
    throw githubError(error, { change: true });
  }

  const until = Date.now() + MERGE_WAIT_MS;

  while (answer.status === 'pending' && answer.uuid && Date.now() < until) {
    await Bun.sleep(MERGE_POLL_MS);
    answer = mergeAnswer(await read(command, ['api', `${path}/${answer.uuid}`]));
  }

  if (answer.status === 'failed')
    throw githubError(new GithubFailure('other', githubReason(answer.message) || undefined), {
      change: true,
    });

  return {
    status: answer.status === 'merged' || answer.status === 'enqueued' ? answer.status : 'pending',
  };
};

// Asking someone who has reviewed is how GitHub asks again. Only an open request can be taken off;
// a review already given stays.
const changeReviewer = (
  command: GhCommand,
  repository: string,
  number: number,
  { action, login, team }: GithubReviewerChange,
) =>
  write(
    command,
    [
      'api',
      '--method',
      action === 'request' ? 'POST' : 'DELETE',
      `repos/${repository}/pulls/${number}/requested_reviewers`,
      '--input',
      '-',
    ],
    JSON.stringify(team ? { team_reviewers: [team] } : { reviewers: [login] }),
  );

// Labels live on the pull request's issue. GitHub keeps a label's name as typed, so removing one
// names it in the path, escaped.
const changeLabel = (
  command: GhCommand,
  repository: string,
  number: number,
  { action, name }: GithubLabelChange,
) =>
  action === 'add'
    ? write(
        command,
        ['api', '--method', 'POST', `repos/${repository}/issues/${number}/labels`, '--input', '-'],
        JSON.stringify({ labels: [name] }),
      )
    : write(command, [
        'api',
        '--method',
        'DELETE',
        `repos/${repository}/issues/${number}/labels/${encodeURIComponent(name)}`,
      ]);

// The repository's labels, for the picker; a hundred covers all but the busiest repositories.
const readLabels = async (command: GhCommand, repository: string, signal?: AbortSignal) =>
  list(await read(command, ['api', `repos/${repository}/labels?per_page=100`], signal)).flatMap(
    parseLabel,
  );

// GitHub runs the job again on the same commit, with the jobs that depend on it, once its run has
// finished.
const rerunJob = (command: GhCommand, repository: string, job: number) =>
  write(command, ['api', '--method', 'POST', `repos/${repository}/actions/jobs/${job}/rerun`]);

const rerunRun = async (
  command: GhCommand,
  repository: string,
  id: number,
  { mode }: GithubRerunInput,
) => {
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new WorkflowControlError('invalid-request', 'Choose a valid workflow run.');
  }

  const { run, jobs } = await readRun(command, repository, id);

  if (
    run.state === 'running' ||
    (mode === 'failed' && run.state !== 'failed' && !jobs.some((job) => job.state === 'failed'))
  ) {
    throw new WorkflowControlError(
      'stale',
      'Refresh checks before re-running this workflow. It must be finished and have failed jobs for a failed-job re-run.',
    );
  }

  await write(command, [
    'api',
    '--method',
    'POST',
    `repos/${repository}/actions/runs/${id}/${mode === 'failed' ? 'rerun-failed-jobs' : 'rerun'}`,
  ]);
};

const candidate = (who: Raw, suggested: boolean): GithubReviewerCandidate[] => {
  const login = text(who.login);
  const name = text(who.name);

  return login ? [{ login, ...(name ? { name } : {}), ...avatarOf(who), suggested }] : [];
};

// GitHub's suggestions from the files' history, then the people who can be assigned in the
// repository, which a search narrows.
const readReviewerCandidates = async (
  command: GhCommand,
  repository: string,
  number: number,
  query: string,
  signal?: AbortSignal,
) => {
  const { owner, name } = splitRepository(repository);

  const data = await graphql(
    command,
    `
      query ($owner: String!, $name: String!, $number: Int!, $search: String!) {
        repository(owner: $owner, name: $name) {
          pullRequest(number: $number) {
            suggestedReviewers {
              reviewer {
                login
                name
                avatarUrl
              }
            }
          }
          assignableUsers(first: 20, query: $search) {
            nodes {
              login
              name
              avatarUrl
            }
          }
        }
      }
    `,
    // Not `query`: gh's own field for the GraphQL document has that name.
    { owner, name, number, search: query },
    signal,
  );

  const repo = record(data.repository);

  const suggested = query
    ? []
    : list(record(repo.pullRequest).suggestedReviewers).flatMap((item) =>
        candidate(record(item.reviewer), true),
      );

  const seen = new Set(suggested.map((person) => person.login));

  return [
    ...suggested,
    ...list(record(repo.assignableUsers).nodes)
      .filter((who) => !seen.has(text(who.login)))
      .flatMap((who) => candidate(who, false)),
  ];
};

// Each line carries its job and step, which the log view groups by.
const readJobLog = async (
  github: GithubFetch,
  repository: string,
  job: number,
  signal?: AbortSignal,
): Promise<GithubJobLog> => {
  try {
    const log = cleanJobLog(await readRestJobLog(github, repository, job, signal));

    return { ...log, sections: logSections(log.text) };
  } catch (error) {
    throw githubError(error, { subject: 'job' });
  }
};

const HIDDEN: Record<GithubRepositories, string> = {
  mine: 'This instance shows only repositories under your own GitHub account.',
  organizations: "This instance shows only your organizations' repositories.",
};

// Whether a repository's owner is the signed-in account, which GitHub compares without case.
const own = (login: string, repository: string) =>
  Boolean(login) && splitRepository(repository).owner.toLowerCase() === login.toLowerCase();

const shows = (scope: GithubRepositories | undefined, login: string, repository: string) => {
  if (scope === 'mine') return own(login, repository);

  if (scope === 'organizations') return Boolean(login) && !own(login, repository);

  return true;
};

/** `scope` keeps every read and write to the owner's own repositories or their organizations'. */
export const createGithubPanel = (
  command: GhCommand = runGh,
  github: GithubFetch = createGithubFetch(),
  scope: () => Promise<GithubRepositories | undefined> = async () => undefined,
) => {
  const login = memoPromise(() =>
    graphql(command, 'query { viewer { login } }', {}).then((data) =>
      text(record(data.viewer).login),
    ),
  );

  const accounts = memoPromise(() =>
    graphql(
      command,
      'query { viewer { login organizations(first: 100) { nodes { login } } } }',
      {},
    ).then((data) => {
      const viewer = record(data.viewer);

      return {
        login: text(viewer.login),
        organizations: list(record(viewer.organizations).nodes).map((node) => text(node.login)),
      };
    }),
  );

  // No caller's signal reaches this read, since another view may be waiting on it too. A write
  // forgets it, so the lists show what the owner just did.
  const authoredReads = createPromiseCache<
    GithubPullsQuery['state'],
    Awaited<ReturnType<typeof readAuthored>>
  >({
    ttlMs: AUTHORED_FRESH,
    maxEntries: 3,
  });

  const ownPulls = (state: GithubPullsQuery['state']) =>
    authoredReads.read(state, () => readAuthored(command, state));

  // Search sometimes answers with nothing and doesn't say so. Empty is the usual answer, so it's
  // only asked again when the last answer had review requests.
  let hadRequests = false;

  const reviewRequests = async (signal?: AbortSignal) => {
    let answer = await readReviewRequests(command, signal);

    for (
      let attempt = 1;
      hadRequests && !answer.requested && attempt < SEARCH_ATTEMPTS;
      attempt += 1
    )
      answer = await readReviewRequests(command, signal);

    hadRequests = answer.requested > 0;

    return answer.pulls;
  };

  const visibleAuthored = async (state: GithubPullsQuery['state'] = 'open') => {
    const [own, current] = await Promise.all([ownPulls(state), scope()]);

    return {
      login: own.login,
      authored: own.authored.filter((pull) => shows(current, own.login, pull.repository)),
      current,
    };
  };

  const visiblePulls = async (
    signal?: AbortSignal,
    state: GithubPullsQuery['state'] = 'open',
  ): Promise<GithubPulls> => {
    const [{ login, authored, current }, reviewing] = await Promise.all([
      visibleAuthored(state),
      state === 'open' ? reviewRequests(signal) : [],
    ]);

    return {
      login,
      authored,
      reviewing: reviewing.filter((pull) => shows(current, login, pull.repository)),
    };
  };

  const shown = async <T>(repository: string, use: () => Promise<T>) => {
    const current = await scope();

    if (current && !shows(current, await login(), repository))
      throw new GithubError(HIDDEN[current]);

    return use();
  };

  const imageSources = new LRUCache<string, Map<string, string>>({
    max: 32,
    ttl: IMAGE_SOURCES_MS,
  });

  const wrote = <T>(repository: string, use: () => Promise<T>) =>
    shown(repository, use).finally(() => {
      authoredReads.clear();
    });

  return {
    readPulls: visiblePulls,
    readPull: (repository: string, number: number, signal?: AbortSignal) =>
      shown(repository, async () => (await readPull(command, repository, number, signal)).detail),
    readImage: (repository: string, number: number, source: string, signal: AbortSignal) =>
      shown(repository, async () => {
        const original = githubImageUrl(source);

        if (!original) return undefined;

        const resolve = async () => {
          const { images } = await readPull(command, repository, number, signal);

          imageSources.set(`${repository}#${number}`, images);

          return images.get(original);
        };

        // A pull with ten images asks ten times as it opens, which shouldn't run gh ten times.
        const target =
          imageSources.get(`${repository}#${number}`)?.get(original) ?? (await resolve());

        return target ? fetchGithubImage(target, signal, fetch, resolve) : undefined;
      }),
    readPullDiff: (repository: string, number: number, signal?: AbortSignal) =>
      shown(repository, () => readPullDiff(command, repository, number, signal)),
    readRuns: async (signal?: AbortSignal) => readRuns(command, await visibleAuthored(), signal),
    readTicketPulls: async (key: string, signal?: AbortSignal) => {
      const [account, current] = await Promise.all([accounts(), scope()]);
      const found = await readTicketPulls(command, key, account, signal);

      return found.filter((pull) => shows(current, account.login, pull.repository));
    },
    searchPulls: async (query: string, signal?: AbortSignal) => {
      const term = query.trim();

      if (!term || term.length > 200 || /\p{Cc}/u.test(term))
        throw new WorkflowControlError('invalid-request', 'Search for up to 200 characters.');

      const [account, current] = await Promise.all([accounts(), scope()]);
      const found = await searchPulls(command, term, account, signal);

      return found.filter((pull) => shows(current, account.login, pull.repository));
    },
    readRun: (repository: string, id: number, signal?: AbortSignal) =>
      shown(repository, () => readRun(command, repository, id, signal)),
    readJobLog: (repository: string, job: number, signal?: AbortSignal) =>
      shown(repository, () => readJobLog(github, repository, job, signal)),
    comment: (repository: string, number: number, body: string) =>
      wrote(repository, () => comment(command, repository, number, body)),
    ready: (repository: string, number: number) =>
      wrote(repository, () => ready(command, repository, number)),
    draft: (repository: string, number: number) =>
      wrote(repository, () => ready(command, repository, number, true)),
    close: (repository: string, number: number) =>
      wrote(repository, () => setState(command, repository, number, 'closed')),
    reopen: (repository: string, number: number) =>
      wrote(repository, () => setState(command, repository, number, 'open')),
    describe: (repository: string, number: number, body: string) =>
      wrote(repository, () => describe(command, repository, number, body)),
    review: (repository: string, number: number, input: GithubReviewInput) =>
      wrote(repository, () => review(command, repository, number, input)),
    merge: (repository: string, number: number, input: GithubMergeInput) =>
      wrote(repository, () => merge(command, repository, number, input)),
    changeReviewer: (repository: string, number: number, change: GithubReviewerChange) =>
      wrote(repository, () => changeReviewer(command, repository, number, change)),
    readLabels: (repository: string, signal?: AbortSignal) =>
      shown(repository, () => readLabels(command, repository, signal)),
    changeLabel: (repository: string, number: number, change: GithubLabelChange) =>
      wrote(repository, () => changeLabel(command, repository, number, change)),
    resolveThread: (repository: string, number: number, thread: string) =>
      wrote(repository, () => resolveThread(command, repository, number, thread)),
    rerunJob: (repository: string, job: number) =>
      wrote(repository, () => rerunJob(command, repository, job)),
    rerunRun: (repository: string, id: number, input: GithubRerunInput) =>
      wrote(repository, () => rerunRun(command, repository, id, input)),
    readReviewerCandidates: (
      repository: string,
      number: number,
      query: string,
      signal?: AbortSignal,
    ) =>
      shown(repository, () => readReviewerCandidates(command, repository, number, query, signal)),
  };
};

export type GithubPanel = ReturnType<typeof createGithubPanel>;
