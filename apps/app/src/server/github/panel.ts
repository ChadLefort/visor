import { logSections } from '@visor/shared/ci/log';
import {
  GITHUB_MERGEABLE,
  GITHUB_PULL_STATES,
  GITHUB_REPOSITORY,
  GITHUB_REVIEW_DECISIONS,
  GITHUB_REVIEW_STATES,
  githubJob,
  githubRun,
  parseGithubCheck,
  splitRepository,
  statusState,
  uniquePulls,
} from '@visor/shared/github/github';
import type {
  GithubComment,
  GithubJobLog,
  GithubLabel,
  GithubLabelChange,
  GithubMerge,
  GithubMergeInput,
  GithubMergeMethod,
  GithubMergeResult,
  GithubPull,
  GithubPullDetail,
  GithubPulls,
  GithubPullsQuery,
  GithubRerunInput,
  GithubReviewer,
  GithubReviewerCandidate,
  GithubReviewerChange,
  GithubReviewInput,
  GithubRun,
  GithubRunDetail,
  GithubStack,
  GithubStackPlace,
  GithubThreadReply,
} from '@visor/shared/github/github';
import { withStage, withStanding } from '@visor/shared/github/github-stage';
import { githubImageUrl } from '@visor/shared/images/github-images';
import { WorkflowControlError } from '@visor/shared/responses';
import type { GithubRepositories } from '@visor/shared/settings/settings';
import { lenient, LooseCountSchema, looseList, LooseTextSchema } from '@visor/shared/wire';
import { LRUCache } from 'lru-cache';
import * as z from 'zod/mini';

import { createPromiseCache, memoPromise } from '~/server/cache/promises';
import { AVATAR_HOST } from '~/server/git/avatar-keys';

import { readActionRun, readActionRuns } from './actions';
import { cleanJobLog, runGh } from './commands';
import type { GhCommand } from './commands';
import {
  failureMessage,
  GITHUB_CHANGE_FAILED,
  GITHUB_READ_FAILED,
  GithubFailure,
  githubReason,
} from './failures';
import type { FailureWording } from './failures';
import { githubImageSources } from './image-sources';
import { fetchGithubImage } from './images';
import { createGithubFetch, readJobLog as readRestJobLog } from './rest';
import type { GithubFetch } from './rest';

// gh errors can echo request details, so callers learn only what kind of failure it was, and for an
// unrecognised one GitHub's own short reason.
export class GithubError extends Error {}

const githubError = (error: unknown, wording: FailureWording = {}) => {
  if (error instanceof GithubFailure) {
    return new GithubError(failureMessage(error, wording), { cause: error });
  }

  // A change's failure may hold what was sent, so only a read's goes to the log.
  return wording.change
    ? new GithubError(GITHUB_CHANGE_FAILED)
    : new GithubError(GITHUB_READ_FAILED, { cause: error });
};

const Filled = z.catch(z.optional(z.string().check(z.minLength(1))), undefined);

const MaybeNumber = z.catch(z.optional(z.number()), undefined);

const Flag = z.catch(z.optional(z.boolean()), undefined);

const nodesOf = <Item extends z.core.$ZodType>(item: Item) => lenient({ nodes: looseList(item) });

const LoginSchema = lenient({ login: LooseTextSchema });

const PersonSchema = lenient({
  login: LooseTextSchema,
  name: LooseTextSchema,
  slug: LooseTextSchema,
  avatarUrl: LooseTextSchema,
});

type Person = z.output<typeof PersonSchema>;

const LabelSchema = lenient({
  name: LooseTextSchema,
  color: LooseTextSchema,
  description: LooseTextSchema,
});

const CommentSchema = lenient({
  author: PersonSchema,
  authorAssociation: LooseTextSchema,
  body: LooseTextSchema,
  bodyHTML: LooseTextSchema,
  state: LooseTextSchema,
  createdAt: z.optional(z.unknown()),
  submittedAt: z.optional(z.unknown()),
});

type Comment = z.output<typeof CommentSchema>;

const CommitsSchema = nodesOf(
  lenient({
    commit: lenient({
      statusCheckRollup: lenient({
        state: z.optional(z.unknown()),
        contexts: nodesOf(z.unknown()),
      }),
    }),
  }),
);

const ThreadSchema = lenient({
  id: LooseTextSchema,
  path: LooseTextSchema,
  line: MaybeNumber,
  startLine: MaybeNumber,
  originalLine: MaybeNumber,
  originalStartLine: MaybeNumber,
  diffSide: LooseTextSchema,
  isResolved: Flag,
  isOutdated: Flag,
  viewerCanResolve: Flag,
  viewerCanUnresolve: Flag,
  viewerCanReply: Flag,
  comments: nodesOf(CommentSchema),
});

const StackSchema = lenient({
  number: MaybeNumber,
  baseRefName: LooseTextSchema,
  entries: nodesOf(
    lenient({
      position: MaybeNumber,
      pullRequest: lenient({
        number: MaybeNumber,
        title: LooseTextSchema,
        state: LooseTextSchema,
        isDraft: Flag,
        headRefName: LooseTextSchema,
        mergeStateStatus: LooseTextSchema,
      }),
    }),
  ),
});

const PullNodeSchema = lenient({
  number: MaybeNumber,
  title: LooseTextSchema,
  url: LooseTextSchema,
  state: LooseTextSchema,
  isDraft: Flag,
  updatedAt: LooseTextSchema,
  headRefName: LooseTextSchema,
  headRefOid: LooseTextSchema,
  baseRefName: LooseTextSchema,
  additions: LooseCountSchema,
  deletions: LooseCountSchema,
  reviewDecision: LooseTextSchema,
  mergeable: LooseTextSchema,
  author: PersonSchema,
  repository: lenient({ nameWithOwner: LooseTextSchema, isArchived: Flag }),
  commits: CommitsSchema,
  checks: CommitsSchema,
  labels: nodesOf(LabelSchema),
  stackEntry: lenient({
    position: MaybeNumber,
    stack: lenient({ number: MaybeNumber, size: MaybeNumber }),
  }),
  latestOpinionatedReviews: nodesOf(CommentSchema),
  latestReviews: nodesOf(CommentSchema),
  reviews: nodesOf(CommentSchema),
  comments: nodesOf(CommentSchema),
  reviewRequests: nodesOf(lenient({ requestedReviewer: PersonSchema })),
  reviewThreads: nodesOf(ThreadSchema),
  stack: StackSchema,
  body: LooseTextSchema,
  bodyHTML: LooseTextSchema,
  viewerCanUpdate: Flag,
  viewerCanMergeAsAdmin: Flag,
  mergeStateStatus: LooseTextSchema,
  mergedAt: Filled,
  mergedBy: lenient({ login: Filled }),
  mergeCommit: lenient({ oid: Filled }),
  closedAt: Filled,
  suggestedReviewers: looseList(lenient({ reviewer: PersonSchema })),
});

type PullNode = z.output<typeof PullNodeSchema>;

const RepositorySchema = lenient({
  mergeCommitAllowed: Flag,
  squashMergeAllowed: Flag,
  rebaseMergeAllowed: Flag,
  viewerDefaultMergeMethod: LooseTextSchema,
  viewerPermission: LooseTextSchema,
  pullRequest: z.optional(z.unknown()),
  assignableUsers: nodesOf(PersonSchema),
});

type Repository = z.output<typeof RepositorySchema>;

const PULL_FIELDS = `number title url state isDraft updatedAt headRefName headRefOid baseRefName additions deletions
  reviewDecision mergeable author { login } repository { nameWithOwner }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
  labels(first: 20) { nodes { name color description } }
  stackEntry { position stack { number size } } viewerCanUpdate`;

const parseLabel = ({ name, color, description }: z.output<typeof LabelSchema>): GithubLabel[] => {
  if (!name) return [];

  return [
    {
      name,
      ...(/^[0-9a-f]{6}$/i.test(color) ? { color: color.toLowerCase() } : {}),
      ...(description ? { description } : {}),
    },
  ];
};

const stackPlace = ({ stackEntry: { position, stack } }: PullNode): GithubStackPlace | undefined =>
  position !== undefined && stack.number !== undefined && stack.size !== undefined
    ? { number: stack.number, position, size: stack.size }
    : undefined;

const authorLogin = (node: Comment | PullNode) => node.author.login || 'ghost';

const rollupOf = (commits: z.output<typeof CommitsSchema>) =>
  commits.nodes[0]?.commit.statusCheckRollup;

const parsePull = (node: PullNode): GithubPull | undefined => {
  const repository = node.repository.nameWithOwner;

  if (!GITHUB_REPOSITORY.test(repository) || node.number === undefined) return undefined;

  const stack = stackPlace(node);
  const head = node.headRefOid;

  return withStanding(
    withStage({
      repository,
      number: node.number,
      title: node.title,
      url: node.url,
      author: authorLogin(node),
      draft: node.isDraft === true,
      state: GITHUB_PULL_STATES[node.state] ?? 'open',
      branch: node.headRefName,
      base: node.baseRefName,
      additions: node.additions,
      deletions: node.deletions,
      review: GITHUB_REVIEW_DECISIONS[node.reviewDecision] ?? 'none',
      mergeable: GITHUB_MERGEABLE[node.mergeable] ?? 'unknown',
      checks: statusState(rollupOf(node.commits)?.state),
      labels: node.labels.nodes.flatMap(parseLabel),
      updatedAt: node.updatedAt,
      editable: node.viewerCanUpdate === true,
      ...(head ? { head } : {}),
      ...(stack ? { stack } : {}),
    }),
  );
};

const parseStack = ({ stack }: PullNode): GithubStack | undefined => {
  if (stack.number === undefined) return undefined;

  const pulls = stack.entries.nodes.flatMap(({ position, pullRequest: pull }) =>
    position !== undefined && pull.number !== undefined
      ? [
          withStage({
            number: pull.number,
            title: pull.title,
            branch: pull.headRefName,
            state: GITHUB_PULL_STATES[pull.state] ?? ('open' as const),
            draft: pull.isDraft === true,
            position,
            status: MERGE_STATES[pull.mergeStateStatus] ?? ('unknown' as const),
          }),
        ]
      : [],
  );

  return {
    number: stack.number,
    base: stack.baseRefName,
    pulls: pulls.sort((a, b) => a.position - b.position),
  };
};

// The pulls and runs views poll together, so they share one read of the owner's pull requests.
const AUTHORED_FRESH = 15_000;

const avatarOf = ({ avatarUrl: avatar }: Person) =>
  avatar.startsWith(`${AVATAR_HOST}/`) ? { avatar } : {};

// Whose words an unattended agent may act on: people with a place in the repository, not anyone
// who can comment on a public one.
const COLLABORATORS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

const WORKFLOW_AUTHORS = new Set(['github-actions', 'github-actions[bot]']);

const parseComment = (node: Comment, review?: GithubComment['review']): GithubComment => {
  const author = authorLogin(node);
  const { body } = node;

  return {
    author,
    ...avatarOf(node.author),
    body,
    createdAt: LooseTextSchema.parse(node.createdAt ?? node.submittedAt),
    ...(review ? { review } : {}),
    ...(COLLABORATORS.has(node.authorAssociation) ? { collaborator: true } : {}),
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

const AnswerSchema = lenient({ data: z.optional(z.unknown()) });

const graphql = async <Data extends z.core.$ZodType>(
  command: GhCommand,
  data: Data,
  query: string,
  variables: Record<string, string | number>,
  signal?: AbortSignal,
) => {
  const answer = AnswerSchema.parse(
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
  );

  return z.parse(data, answer.data);
};

const AuthoredSchema = lenient({
  viewer: lenient({ login: LooseTextSchema, pullRequests: nodesOf(PullNodeSchema) }),
});

const ReviewRequestsSchema = lenient({
  viewer: LoginSchema,
  search: nodesOf(PullNodeSchema),
  reviewed: nodesOf(PullNodeSchema),
});

const SearchSchema = lenient({ search: nodesOf(PullNodeSchema) });

const PullDetailSchema = lenient({ viewer: LoginSchema, repository: RepositorySchema });

const ReadySchema = lenient({ repository: lenient({ pullRequest: PullNodeSchema }) });

const ThreadNodeSchema = lenient({
  node: lenient({
    isResolved: Flag,
    viewerCanResolve: Flag,
    viewerCanUnresolve: Flag,
    viewerCanReply: Flag,
    pullRequest: lenient({
      number: MaybeNumber,
      repository: lenient({ nameWithOwner: LooseTextSchema }),
    }),
  }),
});

const MergeAnswerSchema = lenient({
  status: LooseTextSchema,
  details: lenient({ uuid: LooseTextSchema, message: LooseTextSchema }),
});

const CandidatesSchema = lenient({
  repository: lenient({ pullRequest: PullNodeSchema, assignableUsers: nodesOf(PersonSchema) }),
});

const ViewerSchema = lenient({ viewer: LoginSchema });

const AccountsSchema = lenient({
  viewer: lenient({ login: LooseTextSchema, organizations: nodesOf(LoginSchema) }),
});

const readAuthored = async (command: GhCommand, state: GithubPullsQuery['state']) => {
  const data = await graphql(
    command,
    AuthoredSchema,
    `query {
        viewer { login pullRequests(states: ${state.toUpperCase()}, first: 50, orderBy: { field: UPDATED_AT, direction: DESC }) {
          nodes { ${PULL_FIELDS} repository { isArchived } }
        } }
      }`,
    {},
  );

  const { viewer } = data;

  return {
    login: viewer.login,
    authored: viewer.pullRequests.nodes
      .filter((node) => node.repository.isArchived !== true)
      .flatMap((node) => parsePull(node) ?? [])
      .filter((pull) => pull.state === state),
  };
};

const needsViewerReview = (node: PullNode, login: string) => {
  if (!login) return true;

  const requested = node.reviewRequests.nodes.some(
    (request) => request.requestedReviewer.login.toLowerCase() === login.toLowerCase(),
  );

  // An explicit request overrides an earlier approval, but a new commit alone does not.
  if (requested) return true;

  return !node.latestOpinionatedReviews.nodes.some(
    (review) =>
      review.author.login.toLowerCase() === login.toLowerCase() && review.state === 'APPROVED',
  );
};

const needsDismissedReview = (node: PullNode, login: string) => {
  if (!login || node.reviewDecision !== 'REVIEW_REQUIRED' || !needsViewerReview(node, login)) {
    return false;
  }

  const latest = node.reviews.nodes
    .filter((review) => review.author.login.toLowerCase() === login.toLowerCase())
    .at(-1);

  return latest?.state === 'DISMISSED';
};

const readReviewRequests = async (command: GhCommand, signal?: AbortSignal) => {
  const data = await graphql(
    command,
    ReviewRequestsSchema,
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

  const { login } = data.viewer;
  const { nodes } = data.search;

  const dismissed = data.reviewed.nodes.filter((node) => needsDismissedReview(node, login));

  const pulls = [...nodes.filter((node) => needsViewerReview(node, login)), ...dismissed]
    .flatMap((node) => parsePull(node) ?? [])
    // One already approved needs nothing more from the owner; All PRs still lists it.
    .filter((pull) => pull.state === 'open' && !pull.draft && pull.review !== 'approved');

  return { requested: nodes.length, pulls: uniquePulls(pulls) };
};

const SEARCH_ATTEMPTS = 3;

const STATE_SEARCH: Record<GithubPullsQuery['state'], string> = {
  open: 'is:open',
  closed: 'is:closed is:unmerged',
  merged: 'is:merged',
};

const EVERY_PULL_LIMIT = 100;

// Pull requests that name a Jira ticket in their title or branch, in the owner's account and
// organizations. Search also matches the key in a description that mentions another ticket's
// pull request, so the results are narrowed to the ones named after it.
const readTicketPulls = async (
  command: GhCommand,
  key: string,
  owners: { login: string; organizations: string[] },
  signal?: AbortSignal,
) => {
  const pulls = await searchPulls(command, `"${key}"`, ownerQualifiers(owners), signal);
  const named = new RegExp(`\\b${key}\\b`);

  return pulls.filter((pull) => named.test(pull.title) || named.test(pull.branch));
};

const ownerQualifiers = (
  owners: { login: string; organizations: string[] },
  scope?: GithubRepositories,
) => [
  ...(scope === 'organizations' ? [] : [`user:${owners.login}`]),
  ...(scope === 'mine' ? [] : owners.organizations.map((name) => `org:${name}`)),
];

const searchPulls = async (
  command: GhCommand,
  query: string,
  owners: string[],
  signal?: AbortSignal,
  first = 20,
) => {
  if (!owners.length) return [];

  const data = await graphql(
    command,
    SearchSchema,
    `query($q: String!) {
        search(query: $q, type: ISSUE, first: ${first}) {
          nodes { ... on PullRequest { ${PULL_FIELDS} } }
        }
      }`,
    { q: `${query} is:pr archived:false sort:updated-desc ${owners.join(' ')}` },
    signal,
  );

  return data.search.nodes.flatMap((node) => parsePull(node) ?? []);
};

// A push that moves or drops the commented line leaves GitHub only the line it was first left on,
// so an outdated thread keeps that one and stays in the conversation.
const parseThreads = (node: PullNode) =>
  node.reviewThreads.nodes.flatMap((thread) => {
    const line = thread.line ?? thread.originalLine;
    const startLine = thread.startLine ?? thread.originalStartLine;

    return line !== undefined && thread.path
      ? [
          {
            id: thread.id,
            path: thread.path,
            side: thread.diffSide === 'LEFT' ? ('old' as const) : ('new' as const),
            line,
            ...(startLine !== undefined ? { startLine } : {}),
            resolved: thread.isResolved === true,
            outdated: thread.isOutdated === true,
            resolvable:
              Boolean(thread.id) && thread.isResolved !== true && thread.viewerCanResolve === true,
            unresolvable:
              Boolean(thread.id) &&
              thread.isResolved === true &&
              thread.viewerCanUnresolve === true,
            replyable: Boolean(thread.id) && thread.viewerCanReply === true,
            comments: thread.comments.nodes.map((item) => parseComment(item)),
          },
        ]
      : [];
  });

const parseDetailComments = (node: PullNode) => {
  const reviews = node.reviews.nodes
    // An empty approval says nothing beyond the state the header already shows.
    .filter(
      (review) =>
        review.body || review.state === 'CHANGES_REQUESTED' || review.state === 'APPROVED',
    )
    .map((review) => parseComment(review, GITHUB_REVIEW_STATES[review.state]));

  return [...node.comments.nodes.map((item) => parseComment(item)), ...reviews].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
};

// Who's asked to review and where each one stands. A request still open wins over an older review,
// as GitHub shows it once a reviewer is asked again; a team counts by its name.
const parseReviewers = (node: PullNode): GithubReviewer[] => {
  const requested = node.reviewRequests.nodes.flatMap(({ requestedReviewer: who }) => {
    const login = who.login || who.name;
    const team = who.slug;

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

  const reviewed = node.latestReviews.nodes.flatMap(({ author, state: said }) => {
    const { login } = author;
    const state = GITHUB_REVIEW_STATES[said];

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

const MERGE_ALLOWED: [
  GithubMergeMethod,
  'mergeCommitAllowed' | 'squashMergeAllowed' | 'rebaseMergeAllowed',
][] = [
  ['MERGE', 'mergeCommitAllowed'],
  ['SQUASH', 'squashMergeAllowed'],
  ['REBASE', 'rebaseMergeAllowed'],
];

const parseMerged = (node: PullNode): GithubMerge['merged'] => ({
  at: node.mergedAt,
  by: node.mergedBy.login,
  commit: node.mergeCommit.oid,
});

const parseMerge = (repository: Repository, node: PullNode): GithubMerge => {
  const methods = MERGE_ALLOWED.flatMap(([method, field]) =>
    repository[field] === true ? [method] : [],
  );

  const usual = methods.find((method) => method === repository.viewerDefaultMergeMethod);

  return {
    methods,
    preferred: usual ?? methods[0] ?? 'MERGE',
    status: MERGE_STATES[node.mergeStateStatus] ?? 'unknown',
    bypass: node.viewerCanMergeAsAdmin === true,
    head: node.headRefOid,
    ...(node.state === 'MERGED' ? { merged: parseMerged(node) } : {}),
    closedAt: node.closedAt,
  };
};

// Labels take triage access; an author without it can edit their pull request but not its labels.
const LABEL_PERMISSIONS = new Set(['ADMIN', 'MAINTAIN', 'WRITE', 'TRIAGE']);

const pullImageSources = (node: PullNode) => {
  const bodies = [
    node,
    ...node.comments.nodes,
    ...node.reviews.nodes,
    ...node.reviewThreads.nodes.flatMap((thread) => thread.comments.nodes),
  ];

  return new Map(bodies.flatMap((body) => [...githubImageSources(body.body, body.bodyHTML)]));
};

const PULL_DETAIL_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
        viewer { login }
        repository(owner: $owner, name: $name) {
          mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed viewerDefaultMergeMethod
          viewerPermission
          pullRequest(number: $number) {
          ${PULL_FIELDS} body bodyHTML mergeStateStatus viewerCanMergeAsAdmin
          mergedAt mergedBy { login } mergeCommit { oid } closedAt
          author { avatarUrl }
          stack { number baseRefName entries(first: 50) { nodes {
            position pullRequest { number title state isDraft headRefName mergeStateStatus }
          } } }
          reviewThreads(first: 100) { nodes {
            id path line startLine originalLine originalStartLine diffSide isResolved isOutdated
            viewerCanResolve viewerCanUnresolve viewerCanReply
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

  const data = await graphql(
    command,
    PullDetailSchema,
    PULL_DETAIL_QUERY,
    { owner, name, number },
    signal,
  );

  const repositoryNode = data.repository;
  const node = PullNodeSchema.parse(repositoryNode.pullRequest);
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

  const rollup = rollupOf(node.checks);
  const comments = parseDetailComments(node);
  const { avatar: authorAvatar } = avatarOf(node.author);
  const stack = parseStack(node);

  const detail: GithubPullDetail = {
    pull,
    merge: parseMerge(repositoryNode, node),
    reviewers: parseReviewers(node),
    ...(authorAvatar ? { authorAvatar } : {}),
    viewer: data.viewer.login,
    body: node.body,
    labelable: LABEL_PERMISSIONS.has(repositoryNode.viewerPermission),
    threads: parseThreads(node),
    checks: (rollup?.contexts.nodes ?? []).flatMap((check) => parseGithubCheck(check) ?? []),
    comments,
    ...(stack ? { stack } : {}),
  };

  return { detail, images: pullImageSources(node) };
};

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

const ViewedFilesSchema = lenient({
  repository: lenient({
    pullRequest: lenient({
      files: lenient({
        nodes: looseList(lenient({ path: LooseTextSchema, viewerViewedState: LooseTextSchema })),
        pageInfo: lenient({ hasNextPage: Flag, endCursor: Filled }),
      }),
    }),
  }),
});

const VIEWED_PAGES = 30;

// oxlint-disable-next-line visor/comments
// What the owner marked Viewed on GitHub; GitHub clears a mark itself once the file changes again.
const readViewedFiles = async (
  command: GhCommand,
  repository: string,
  number: number,
  signal?: AbortSignal,
) => {
  const { owner, name } = splitRepository(repository);
  const paths: string[] = [];
  let after: string | undefined;

  for (let page = 0; page < VIEWED_PAGES; page += 1) {
    const data = await graphql(
      command,
      ViewedFilesSchema,
      `query ($owner: String!, $name: String!, $number: Int!${after ? ', $after: String!' : ''}) {
        repository(owner: $owner, name: $name) {
          pullRequest(number: $number) {
            files(first: 100${after ? ', after: $after' : ''}) {
              nodes { path viewerViewedState }
              pageInfo { hasNextPage endCursor }
            }
          }
        }
      }`,
      { owner, name, number, ...(after ? { after } : {}) },
      signal,
    );

    const { pullRequest } = data.repository;

    paths.push(
      ...pullRequest.files.nodes
        .filter((file) => file.viewerViewedState === 'VIEWED')
        .map((file) => file.path),
    );
    after = pullRequest.files.pageInfo.hasNextPage
      ? pullRequest.files.pageInfo.endCursor
      : undefined;

    if (!after) break;
  }

  return paths;
};

const PullIdSchema = lenient({
  repository: lenient({ pullRequest: lenient({ id: LooseTextSchema }) }),
});

const readPullId = async (command: GhCommand, repository: string, number: number) => {
  const { owner, name } = splitRepository(repository);

  const data = await graphql(
    command,
    PullIdSchema,
    `
      query ($owner: String!, $name: String!, $number: Int!) {
        repository(owner: $owner, name: $name) {
          pullRequest(number: $number) {
            id
          }
        }
      }
    `,
    { owner, name, number },
  );

  return data.repository.pullRequest.id;
};

const markViewed = (command: GhCommand, id: string, path: string, viewed: boolean) =>
  write(command, [
    'api',
    'graphql',
    '-f',
    `query=mutation ($id: ID!, $path: String!) { ${viewed ? 'markFileAsViewed' : 'unmarkFileAsViewed'}(input: { pullRequestId: $id, path: $path }) { clientMutationId } }`,
    '-f',
    `id=${id}`,
    '-f',
    `path=${path}`,
  ]);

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
    ReadySchema,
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

  const pull = data.repository.pullRequest;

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

type ThreadNode = z.output<typeof ThreadNodeSchema>['node'];

const THREAD_CHANGES = {
  resolve: {
    allowed: (node: ThreadNode) => node.isResolved !== true && node.viewerCanResolve === true,
    refusal: 'Only an open thread on this pull request can be resolved.',
    mutation:
      'mutation ($id: ID!) { resolveReviewThread(input: { threadId: $id }) { thread { isResolved } } }',
  },
  unresolve: {
    allowed: (node: ThreadNode) => node.isResolved === true && node.viewerCanUnresolve === true,
    refusal: 'Only a resolved thread on this pull request can be reopened.',
    mutation:
      'mutation ($id: ID!) { unresolveReviewThread(input: { threadId: $id }) { thread { isResolved } } }',
  },
  reply: {
    allowed: (node: ThreadNode) => node.viewerCanReply === true,
    refusal: 'Only a thread on this pull request that takes replies can be answered.',
    mutation:
      'mutation ($id: ID!, $body: String!) { addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $id, body: $body }) { comment { id } } }',
  },
};

type ThreadChange = keyof typeof THREAD_CHANGES;

// oxlint-disable-next-line visor/comments
// A thread's id names it anywhere on GitHub, so it's checked to be this pull request's, and still
// open to the change for the viewer, before it's changed.
const changeThread = async (
  command: GhCommand,
  repository: string,
  number: number,
  thread: string,
  change: ThreadChange,
  fields: string[] = [],
) => {
  const data = await graphql(
    command,
    ThreadNodeSchema,
    `
      query ($id: ID!) {
        node(id: $id) {
          ... on PullRequestReviewThread {
            isResolved
            viewerCanResolve
            viewerCanUnresolve
            viewerCanReply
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

  const { node } = data;
  const pull = node.pullRequest;
  const owner = pull.repository.nameWithOwner;
  const { allowed, refusal, mutation } = THREAD_CHANGES[change];

  if (
    pull.number !== number ||
    owner.toLowerCase() !== repository.toLowerCase() ||
    !allowed(node)
  ) {
    throw new WorkflowControlError('stale', `${refusal} Refresh the pull request.`);
  }

  await write(command, [
    'api',
    'graphql',
    '-f',
    `query=${mutation}`,
    '-f',
    `id=${thread}`,
    ...fields,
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

const MERGE_WAIT_MS = 60_000;
const MERGE_POLL_MS = 1000;

const mergeAnswer = (value: unknown) => {
  const { status, details } = MergeAnswerSchema.parse(value);

  return { status, uuid: details.uuid, message: details.message };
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
  sleep: (ms: number) => Promise<void>,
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
    await sleep(MERGE_POLL_MS);
    answer = mergeAnswer(await read(command, ['api', `${path}/${answer.uuid}`]));
  }

  if (answer.status === 'failed') {
    throw githubError(new GithubFailure('other', githubReason(answer.message) || undefined), {
      change: true,
    });
  }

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
  looseList(LabelSchema)
    .parse(await read(command, ['api', `repos/${repository}/labels?per_page=100`], signal))
    .flatMap(parseLabel);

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

const candidate = (who: Person, suggested: boolean): GithubReviewerCandidate[] => {
  const { login, name } = who;

  return login ? [{ login, ...(name ? { name } : {}), ...avatarOf(who), suggested }] : [];
};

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
    CandidatesSchema,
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

  const repo = data.repository;

  const suggested = query
    ? []
    : repo.pullRequest.suggestedReviewers.flatMap((item) => candidate(item.reviewer, true));

  const seen = new Set(suggested.map((person) => person.login));

  return [
    ...suggested,
    ...repo.assignableUsers.nodes
      .filter((who) => !seen.has(who.login))
      .flatMap((who) => candidate(who, false)),
  ];
};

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

export const createGithubPanel = (
  command: GhCommand = runGh,
  github: GithubFetch = createGithubFetch(),
  scope: () => Promise<GithubRepositories | undefined> = async () => undefined,
  sleep: (ms: number) => Promise<void> = Bun.sleep,
) => {
  const login = memoPromise(() =>
    graphql(command, ViewerSchema, 'query { viewer { login } }', {}).then(
      (data) => data.viewer.login,
    ),
  );

  const accounts = memoPromise(() =>
    graphql(
      command,
      AccountsSchema,
      'query { viewer { login organizations(first: 100) { nodes { login } } } }',
      {},
    ).then(({ viewer }) => ({
      login: viewer.login,
      organizations: viewer.organizations.nodes.map((node) => node.login),
    })),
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

  const everyReads = createPromiseCache<string, GithubPull[]>({
    ttlMs: AUTHORED_FRESH,
    maxEntries: 9,
  });

  // Search sometimes answers with nothing and doesn't say so. Empty is the usual answer, so it's
  // only asked again when the last answer had review requests.
  let hadRequests = false;

  const reviewRequests = async (signal?: AbortSignal) => {
    let answer = await readReviewRequests(command, signal);

    for (
      let attempt = 1;
      hadRequests && !answer.requested && attempt < SEARCH_ATTEMPTS;
      attempt += 1
    ) {
      answer = await readReviewRequests(command, signal);
    }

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

  const everyPull = async (
    signal?: AbortSignal,
    state: GithubPullsQuery['state'] = 'open',
  ): Promise<GithubPull[]> => {
    const [account, current] = await Promise.all([accounts(), scope()]);

    const [found, own] = await Promise.all([
      everyReads.read(`${current ?? 'all'}:${state}`, () =>
        searchPulls(
          command,
          STATE_SEARCH[state],
          ownerQualifiers(account, current),
          undefined,
          EVERY_PULL_LIMIT,
        ),
      ),
      visiblePulls(signal, state),
    ]);

    return uniquePulls([...found, ...own.authored, ...own.reviewing]);
  };

  const shown = async <T>(repository: string, use: () => Promise<T>) => {
    const current = await scope();

    if (current && !shows(current, await login(), repository)) {
      throw new GithubError(HIDDEN[current]);
    }

    return use();
  };

  const imageSources = new LRUCache<string, Map<string, string>>({
    max: 32,
    ttl: IMAGE_SOURCES_MS,
  });

  const wrote = <T>(repository: string, use: () => Promise<T>) =>
    shown(repository, use).finally(() => {
      authoredReads.clear();
      everyReads.clear();
    });

  return {
    readPulls: visiblePulls,
    readEveryPull: everyPull,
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
    readViewedFiles: (repository: string, number: number, signal?: AbortSignal) =>
      shown(repository, async () => ({
        paths: await readViewedFiles(command, repository, number, signal),
      })),
    setViewedFile: (repository: string, number: number, path: string, viewed: boolean) =>
      shown(repository, async () => {
        const id = await readPullId(command, repository, number);

        if (!id) throw new GithubError(GITHUB_READ_FAILED);

        await markViewed(command, id, path, viewed);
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

      if (!term || term.length > 200 || /\p{Cc}/u.test(term)) {
        throw new WorkflowControlError('invalid-request', 'Search for up to 200 characters.');
      }

      const [account, current] = await Promise.all([accounts(), scope()]);
      const found = await searchPulls(command, term, ownerQualifiers(account), signal);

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
      wrote(repository, () => merge(command, repository, number, input, sleep)),
    changeReviewer: (repository: string, number: number, change: GithubReviewerChange) =>
      wrote(repository, () => changeReviewer(command, repository, number, change)),
    readLabels: (repository: string, signal?: AbortSignal) =>
      shown(repository, () => readLabels(command, repository, signal)),
    changeLabel: (repository: string, number: number, change: GithubLabelChange) =>
      wrote(repository, () => changeLabel(command, repository, number, change)),
    resolveThread: (repository: string, number: number, thread: string) =>
      wrote(repository, () => changeThread(command, repository, number, thread, 'resolve')),
    unresolveThread: (repository: string, number: number, thread: string) =>
      wrote(repository, () => changeThread(command, repository, number, thread, 'unresolve')),
    replyToThread: (repository: string, number: number, { thread, body }: GithubThreadReply) =>
      wrote(repository, () =>
        changeThread(command, repository, number, thread, 'reply', ['-f', `body=${body}`]),
      ),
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
