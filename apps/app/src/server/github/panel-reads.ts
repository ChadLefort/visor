import { logSections } from '@visor/shared/ci/log';
import {
  ACTION_RUN_FIELDS,
  AUTHORED_PULLS_LIMIT,
  GITHUB_REVIEW_STATES,
  githubJob,
  githubRun,
  parseActionRun,
  parseGithubCheck,
  splitRepository,
  uniquePulls,
} from '@visor/shared/github/github';
import type {
  GithubJobLog,
  GithubMerge,
  GithubMergeMethod,
  GithubPullDetail,
  GithubPulls,
  GithubPullsQuery,
  GithubReviewer,
  GithubReviewerCandidate,
  GithubRun,
  GithubRunDetail,
} from '@visor/shared/github/github';
import type { GithubRepositories } from '@visor/shared/settings/settings';
import { lenient, LooseCountSchema, looseList, LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { cleanJobLog } from './commands';
import type { GhCommand } from './commands';
import {
  failureMessage,
  GITHUB_CHANGE_FAILED,
  GITHUB_READ_FAILED,
  GithubFailure,
} from './failures';
import type { FailureWording } from './failures';
import { githubImageSources } from './image-sources';
import {
  AuthoredSchema,
  avatarOf,
  CandidatesSchema,
  LabelSchema,
  MERGE_STATES,
  pagesOf,
  parseComment,
  parseLabel,
  parsePull,
  parseStack,
  PULL_FIELDS,
  PullDetailSchema,
  PullNodeSchema,
  ReviewRequestsSchema,
  rollupOf,
  SearchSchema,
  ThreadSchema,
} from './panel-schema';
import type { Person, PullNode, Repository } from './panel-schema';
import { readJobLog } from './rest';
import type { GithubFetch } from './rest';

// gh errors can echo request details, so callers learn only what kind of failure it was, and for an
// unrecognised one GitHub's own short reason.
export class GithubError extends Error {}

export const githubError = (error: unknown, wording: FailureWording = {}) => {
  if (error instanceof GithubFailure) {
    return new GithubError(failureMessage(error, wording), { cause: error });
  }

  // A change's failure may hold what was sent, so only a read's goes to the log.
  return wording.change
    ? new GithubError(GITHUB_CHANGE_FAILED)
    : new GithubError(GITHUB_READ_FAILED, { cause: error });
};

export const read = async (
  command: GhCommand,
  args: string[],
  signal?: AbortSignal,
  subject?: string,
) => {
  try {
    return JSON.parse(await command(args, { signal })) as unknown;
  } catch (error) {
    throw githubError(error, { subject });
  }
};

const AnswerSchema = lenient({ data: z.optional(z.unknown()) });

export const graphql = async <Data extends z.core.$ZodType>(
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

export const readAuthored = async (command: GhCommand, state: GithubPullsQuery['state']) => {
  const data = await graphql(
    command,
    AuthoredSchema,
    `query {
        viewer { login pullRequests(states: ${state.toUpperCase()}, first: ${AUTHORED_PULLS_LIMIT}, orderBy: { field: UPDATED_AT, direction: DESC }) {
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

export const readReviewRequests = async (command: GhCommand, signal?: AbortSignal) => {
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
    .filter((pull) => pull.state === 'open' && !pull.draft && pull.review !== 'approved');

  return { requested: nodes.length, pulls: uniquePulls(pulls) };
};

// Pull requests that name a Jira ticket in their title or branch, in the owner's account and
// organizations. Search also matches the key in a description that mentions another ticket's
// pull request, so the results are narrowed to the ones named after it.
export const readTicketPulls = async (
  command: GhCommand,
  key: string,
  owners: { login: string; organizations: string[] },
  signal?: AbortSignal,
) => {
  const pulls = await searchPulls(command, `"${key}"`, ownerQualifiers(owners), signal);
  const named = new RegExp(`\\b${key}\\b`);

  return pulls.filter((pull) => named.test(pull.title) || named.test(pull.branch));
};

export const ownerQualifiers = (
  owners: { login: string; organizations: string[] },
  scope?: GithubRepositories,
) => [
  ...(scope === 'organizations' ? [] : [`user:${owners.login}`]),
  ...(scope === 'mine' ? [] : owners.organizations.map((name) => `org:${name}`)),
];

export const searchPulls = async (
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
    .filter(
      (review) =>
        review.body || review.state === 'CHANGES_REQUESTED' || review.state === 'APPROVED',
    )
    .map((review) => parseComment(review, GITHUB_REVIEW_STATES[review.state]));

  return [...node.comments.nodes.map((item) => parseComment(item)), ...reviews].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
};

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

const DIFF_LIMIT = { files: 300, lines: 20_000 };

const MOST_PAGES = 30;

type Page<Node> = {
  nodes: Node[];
  pageInfo: { hasNextPage?: boolean; endCursor?: string };
};

const everyNode = async <Node>(first: Page<Node>, read: (after: string) => Promise<Page<Node>>) => {
  const nodes = [...first.nodes];
  let { pageInfo } = first;

  for (let page = 1; page < MOST_PAGES && pageInfo.hasNextPage && pageInfo.endCursor; page += 1) {
    const next = await read(pageInfo.endCursor);

    nodes.push(...next.nodes);
    pageInfo = next.pageInfo;
  }

  return nodes;
};

const THREAD_PAGE = `nodes {
            id path line startLine originalLine originalStartLine diffSide isResolved isOutdated
            viewerCanResolve viewerCanUnresolve viewerCanReply
            comments(first: 30) { nodes { author { login avatarUrl } authorAssociation body bodyHTML createdAt } }
          } pageInfo { hasNextPage endCursor }`;

const ThreadPageSchema = lenient({
  repository: lenient({ pullRequest: lenient({ reviewThreads: pagesOf(ThreadSchema) }) }),
});

const PULL_DETAIL_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
        viewer { login }
        repository(owner: $owner, name: $name) {
          mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed viewerDefaultMergeMethod
          viewerPermission
          pullRequest(number: $number) {
          ${PULL_FIELDS} changedFiles body bodyHTML mergeStateStatus viewerCanMergeAsAdmin
          mergedAt mergedBy { login } mergeCommit { oid } closedAt
          author { avatarUrl }
          stack { number baseRefName entries(first: 50) { nodes {
            position pullRequest { number title state isDraft headRefName mergeStateStatus }
          } } }
          reviewThreads(first: 100) { ${THREAD_PAGE} }
          comments(last: 50) { nodes { author { login avatarUrl } authorAssociation body bodyHTML createdAt } }
          reviews(last: 30) { nodes { author { login avatarUrl } authorAssociation body bodyHTML state submittedAt } }
          reviewRequests(first: 20) { nodes { requestedReviewer {
            ... on User { login avatarUrl } ... on Bot { login avatarUrl }
            ... on Mannequin { login avatarUrl } ... on Team { name slug avatarUrl }
          } } }
          latestReviews(first: 30) { nodes { author { login avatarUrl } state } }
          checks: commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes {
            ... on CheckRun { name status conclusion detailsUrl checkSuite { conclusion workflowRun { workflow { name databaseId } } } }
            ... on StatusContext { context state targetUrl }
          } } } } } }
        } }
      }`;

const SuiteSchema = lenient({
  checkSuite: lenient({
    conclusion: LooseTextSchema,
    workflowRun: lenient({ workflow: lenient({ databaseId: z.optional(z.unknown()) }) }),
  }),
});

// oxlint-disable-next-line visor/comments -- how GitHub's concurrency groups end a run
/**
 * One push can start a workflow twice on the same commit, and the repository's concurrency then
 * cancels the older run. That copy isn't a failure or a skip, so its checks drop out.
 */
const currentChecks = (contexts: readonly unknown[]) => {
  const checks = contexts.flatMap((context) => {
    const check = parseGithubCheck(context);
    const { conclusion, workflowRun } = SuiteSchema.parse(context).checkSuite;

    return check
      ? [
          {
            check,
            cancelled: conclusion === 'CANCELLED',
            workflow: workflowRun.workflow.databaseId ?? check.workflow,
          },
        ]
      : [];
  });

  return checks
    .filter(
      ({ check: { runId }, cancelled, workflow }) =>
        !cancelled ||
        runId === undefined ||
        !checks.some((other) => other.workflow === workflow && (other.check.runId ?? 0) > runId),
    )
    .map(({ check }) => check);
};

export const readPull = async (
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

  node.reviewThreads.nodes = await everyNode(node.reviewThreads, async (after) => {
    const more = await graphql(
      command,
      ThreadPageSchema,
      `query($owner: String!, $name: String!, $number: Int!, $after: String!) {
        repository(owner: $owner, name: $name) { pullRequest(number: $number) {
          reviewThreads(first: 100, after: $after) { ${THREAD_PAGE} }
        } }
      }`,
      { owner, name, number, after },
      signal,
    );

    return more.repository.pullRequest.reviewThreads;
  });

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
    checks: currentChecks(rollup?.contexts.nodes ?? []),
    comments,
    ...(stack ? { stack } : {}),
  };

  return {
    detail,
    images: pullImageSources(node),
    diffTooLarge:
      node.changedFiles > DIFF_LIMIT.files || pull.additions + pull.deletions > DIFF_LIMIT.lines,
  };
};

export const readRuns = async (
  command: GhCommand,
  { login, authored }: Pick<GithubPulls, 'login' | 'authored'>,
  signal?: AbortSignal,
): Promise<GithubRun[]> => {
  const repositories = [...new Set(authored.map((pull) => pull.repository))].slice(0, 8);

  const runs = await Promise.all(
    repositories.map(async (repository) => {
      const listed = await read(
        command,
        [
          'run',
          'list',
          '--repo',
          repository,
          ...(login ? ['--user', login] : []),
          '--limit',
          '15',
          '--json',
          ACTION_RUN_FIELDS,
        ],
        signal,
        'run',
      );

      return looseList(z.unknown())
        .parse(listed)
        .flatMap((run) => githubRun(repository, parseActionRun(run)) ?? []);
    }),
  );

  return runs.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
};

export const readRun = async (
  command: GhCommand,
  repository: string,
  id: number,
  signal?: AbortSignal,
): Promise<GithubRunDetail> => {
  const observed = parseActionRun(
    await read(
      command,
      ['run', 'view', String(id), '--repo', repository, '--json', `${ACTION_RUN_FIELDS},jobs`],
      signal,
      'run',
    ),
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
      files: pagesOf(lenient({ path: LooseTextSchema, viewerViewedState: LooseTextSchema })),
    }),
  }),
});

// oxlint-disable-next-line visor/comments -- GitHub's Viewed marks
// What the owner marked Viewed on GitHub; GitHub clears a mark itself once the file changes again.
export const readViewedFiles = async (
  command: GhCommand,
  repository: string,
  number: number,
  signal?: AbortSignal,
) => {
  const { owner, name } = splitRepository(repository);

  const read = async (after?: string) => {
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

    return data.repository.pullRequest.files;
  };

  const files = await everyNode(await read(), read);

  return files.filter((file) => file.viewerViewedState === 'VIEWED').map((file) => file.path);
};

const PullIdSchema = lenient({
  repository: lenient({ pullRequest: lenient({ id: LooseTextSchema }) }),
});

export const readPullId = async (command: GhCommand, repository: string, number: number) => {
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

// oxlint-disable-next-line visor/comments -- GitHub answers 406 for a diff over 20,000 lines
// GitHub won't send a pull request's whole diff past 20,000 lines, but it still lists each file's
// own patch, leaving out only one too large by itself.
const DIFF_TOO_LARGE = /diff exceeded the maximum/i;

const PullFileSchema = lenient({
  filename: LooseTextSchema,
  previous_filename: LooseTextSchema,
  status: LooseTextSchema,
  changes: LooseCountSchema,
  patch: LooseTextSchema,
});

type PullFile = z.infer<typeof PullFileSchema>;

// oxlint-disable-next-line visor/comments -- @pierre/diffs reads only a 100% similarity as a pure rename
// GitHub doesn't say how alike a renamed file is, and diff readers take only 100% as a rename
// with no changes, which is one GitHub sends no patch for.
const renameLines = (from: string, to: string, patch: string) => [
  `similarity index ${patch ? 50 : 100}%`,
  `rename from ${from}`,
  `rename to ${to}`,
];

const filePatch = ({ filename, previous_filename: renamed, status, changes, patch }: PullFile) => {
  const from = renamed || filename;
  const moved = from !== filename;
  const header = [`diff --git a/${from} b/${filename}`];

  if (status === 'added') header.push('new file mode 100644');

  if (status === 'removed') header.push('deleted file mode 100644');

  if (moved) header.push(...renameLines(from, filename, patch));

  if (!patch) {
    if (!moved && !changes) header.push(`Binary files a/${from} and b/${filename} differ`);

    return header.join('\n');
  }

  const before = status === 'added' ? '/dev/null' : `a/${from}`;
  const after = status === 'removed' ? '/dev/null' : `b/${filename}`;

  return [...header, `--- ${before}`, `+++ ${after}`, patch].join('\n');
};

const readPullFiles = async (command: GhCommand, repository: string, number: number) => {
  const pages = looseList(looseList(PullFileSchema)).parse(
    await read(command, [
      'api',
      '--paginate',
      '--slurp',
      `repos/${repository}/pulls/${number}/files?per_page=100`,
    ]),
  );

  return `${pages
    .flat()
    .filter(({ filename }) => filename)
    .map(filePatch)
    .join('\n')}\n`;
};

export const readPullDiff = async (
  command: GhCommand,
  repository: string,
  number: number,
  tooLarge = false,
) => {
  if (tooLarge) return { patch: await readPullFiles(command, repository, number) };

  try {
    return { patch: await command(['pr', 'diff', String(number), '--repo', repository]) };
  } catch (error) {
    if (error instanceof GithubFailure && DIFF_TOO_LARGE.test(error.reason ?? '')) {
      return { patch: await readPullFiles(command, repository, number) };
    }

    throw githubError(error);
  }
};

export const readLabels = async (command: GhCommand, repository: string, signal?: AbortSignal) =>
  looseList(LabelSchema)
    .parse(await read(command, ['api', `repos/${repository}/labels?per_page=100`], signal))
    .flatMap(parseLabel);

const candidate = (who: Person, suggested: boolean): GithubReviewerCandidate[] => {
  const { login, name } = who;

  return login ? [{ login, ...(name ? { name } : {}), ...avatarOf(who), suggested }] : [];
};

export const readReviewerCandidates = async (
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

export const readPanelJobLog = async (
  github: GithubFetch,
  repository: string,
  job: number,
  signal?: AbortSignal,
): Promise<GithubJobLog> => {
  try {
    const log = cleanJobLog(await readJobLog(github, repository, job, signal));

    return { ...log, sections: logSections(log.text) };
  } catch (error) {
    throw githubError(error, { subject: 'job' });
  }
};
