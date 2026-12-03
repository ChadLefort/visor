import { errorMessage } from '@visor/cli-shared/error-message';
import { isInsideTmux, tmuxNewWindow } from '@visor/cli-shared/features/github/tmux';
import { runCapture } from '@visor/cli-shared/process/shell';
import type { Result } from '@visor/cli-shared/result';
import {
  ACTION_RUN_FIELDS,
  GITHUB_MERGEABLE,
  GITHUB_PULL_STATES,
  GITHUB_REVIEW_DECISIONS,
  githubJob,
  githubRun,
  parseActionRun,
  parseGithubCheck,
  splitRepository,
} from '@visor/shared/github/github';
import type {
  GithubCheck,
  GithubCheckState,
  GithubJob,
  GithubPull,
  GithubPullDetail,
  GithubRun,
} from '@visor/shared/github/github';
import { withStage, withStanding } from '@visor/shared/github/github-stage';
import { singleQuote } from '@visor/shared/terminal/shell-quote';
import {
  JsonObjectSchema,
  lenient,
  LooseCountSchema,
  LooseFlagSchema,
  looseList,
  LooseTextSchema,
  ObjectOrEmptySchema,
  parseOrThrow,
} from '@visor/shared/wire';
import * as z from 'zod/mini';

export type GithubPullChecks = Pick<GithubPullDetail, 'pull' | 'checks'> & { changedFiles: number };

export type GithubPullPage = GithubPullChecks & Pick<GithubPullDetail, 'body' | 'comments'>;

export type GithubRepo = {
  nameWithOwner: string;
  owner: string;
  name: string;
  description: string;
  isPrivate: boolean;
};

const runGh = async (args: string[]): Promise<Result<string>> => {
  const result = await runCapture('gh', args);

  if (result.exitCode !== 0) {
    const msg = result.stderr.trim() || result.stdout.trim() || 'gh command failed';

    return { ok: false, error: msg };
  }

  return { ok: true, data: result.stdout };
};

const wrongShape = () => new Error('gh returned JSON of the wrong shape');

const AuthorSchema = lenient({ login: LooseTextSchema });

const GhListSchema = z.array(z.unknown()).check(z.maxLength(500));

const PullFields = {
  number: LooseCountSchema,
  title: LooseTextSchema,
  url: LooseTextSchema,
  author: AuthorSchema,
  isDraft: LooseFlagSchema,
  state: LooseTextSchema,
  headRefName: LooseTextSchema,
  baseRefName: LooseTextSchema,
  additions: LooseCountSchema,
  deletions: LooseCountSchema,
  changedFiles: LooseCountSchema,
  reviewDecision: LooseTextSchema,
  mergeable: LooseTextSchema,
  statusCheckRollup: looseList(z.unknown()),
  updatedAt: LooseTextSchema,
};

const PullsSchema = z.array(lenient(PullFields)).check(z.maxLength(500));

type Pull = z.output<typeof PullsSchema>[number];

const PullDetailSchema = z.object({
  ...PullFields,
  body: LooseTextSchema,
  comments: looseList(
    lenient({ author: AuthorSchema, body: LooseTextSchema, createdAt: LooseTextSchema }),
  ),
});

const BranchPullsSchema = z.object({
  data: lenient({ repository: ObjectOrEmptySchema }),
});

const BranchNodesSchema = lenient({
  nodes: looseList(
    lenient({ number: LooseCountSchema, state: LooseTextSchema, mergeable: LooseTextSchema }),
  ),
});

const RepoSchema = lenient({
  nameWithOwner: LooseTextSchema,
  name: LooseTextSchema,
  description: LooseTextSchema,
  isPrivate: LooseFlagSchema,
});

const readGh = async <T>(
  args: string[],
  what: string,
  parse: (value: unknown) => T,
): Promise<Result<T>> => {
  const result = await runGh(args);

  if (!result.ok) return result;

  try {
    return { ok: true, data: parse(JSON.parse(result.data)) };
  } catch (error) {
    return {
      ok: false,
      error: `Failed to parse ${what}: ${errorMessage(error)}`,
    };
  }
};

// gh's `statusCheckRollup` lists the checks without GitHub's overall state, so it comes from
// them: a failure anywhere fails the rollup, as on GitHub; anything unfinished keeps it running.
const rollupState = (checks: GithubCheck[]): GithubCheckState => {
  if (!checks.length) return 'none';

  const states = new Set(checks.map((check) => check.state));

  if (states.has('failed')) return 'failed';

  if (states.has('running')) return 'running';

  return states.has('passed') ? 'passed' : 'neutral';
};

const parsePR = (repository: string, raw: Pull): GithubPullChecks => {
  const checks = raw.statusCheckRollup.flatMap((check) => parseGithubCheck(check) ?? []);

  const pull: GithubPull = withStanding(
    withStage({
      repository,
      number: raw.number,
      title: raw.title,
      url: raw.url,
      author: raw.author.login,
      draft: raw.isDraft,
      state: GITHUB_PULL_STATES[raw.state] ?? 'open',
      branch: raw.headRefName,
      base: raw.baseRefName,
      additions: raw.additions,
      deletions: raw.deletions,
      review: GITHUB_REVIEW_DECISIONS[raw.reviewDecision] ?? 'none',
      mergeable: GITHUB_MERGEABLE[raw.mergeable] ?? 'unknown',
      checks: rollupState(checks),
      labels: [],
      updatedAt: raw.updatedAt,
    }),
  );

  return { pull, checks, changedFiles: raw.changedFiles };
};

const PR_LIST_FIELDS =
  'number,title,state,headRefName,baseRefName,url,author,isDraft,mergeable,reviewDecision,additions,deletions,changedFiles,statusCheckRollup,updatedAt';

const readPRList = (repo: string, filter: string[], what: string) =>
  readGh(
    ['pr', 'list', '--repo', repo, ...filter, '--json', PR_LIST_FIELDS, '--limit', '20'],
    what,
    (value) => parseOrThrow(PullsSchema, value, wrongShape).map((pr) => parsePR(repo, pr)),
  );

export const fetchMyPRs = (repo: string): Promise<Result<GithubPullChecks[]>> =>
  readPRList(repo, ['--author', '@me'], 'PR list');

export const fetchReviewRequests = (repo: string): Promise<Result<GithubPullChecks[]>> =>
  readPRList(repo, ['--search', 'review-requested:@me'], 'review requests');

export type BranchPull = Pick<GithubPull, 'number' | 'state' | 'mergeable'>;

const branchPullsQuery = (branches: readonly string[]) =>
  `query($owner: String!, $name: String!, ${branches.map((_, index) => `$b${index}: String!`).join(', ')}) {
  repository(owner: $owner, name: $name) {
${branches
  .map(
    (_, index) =>
      `    b${index}: pullRequests(headRefName: $b${index}, first: 1, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { number state mergeable } }`,
  )
  .join('\n')}
  }
}`;

export const fetchBranchPulls = async (
  repo: string,
  branches: readonly string[],
): Promise<Result<Record<string, BranchPull>>> => {
  if (branches.length === 0) return { ok: true, data: {} };

  const { owner, name } = splitRepository(repo);

  return readGh(
    [
      'api',
      'graphql',
      '-f',
      `query=${branchPullsQuery(branches)}`,
      '-f',
      `owner=${owner}`,
      '-f',
      `name=${name}`,
      ...branches.flatMap((branch, index) => ['-f', `b${index}=${branch}`]),
    ],
    'branch pull requests',
    (value) => {
      const found = parseOrThrow(BranchPullsSchema, value, wrongShape).data.repository;

      return Object.fromEntries(
        branches.flatMap((branch, index) => {
          const [newest] = BranchNodesSchema.parse(found[`b${index}`]).nodes;

          return newest
            ? [
                [
                  branch,
                  {
                    number: newest.number,
                    state: GITHUB_PULL_STATES[newest.state] ?? 'open',
                    mergeable: GITHUB_MERGEABLE[newest.mergeable] ?? 'unknown',
                  },
                ],
              ]
            : [];
        }),
      );
    },
  );
};

const fetchCurrentRepo = async (): Promise<Result<string>> => {
  const result = await runGh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']);

  return result.ok ? { ok: true, data: result.data.trim() } : result;
};

export const buildRepo = async (githubRepo: string | undefined): Promise<Result<string>> =>
  githubRepo ? { ok: true, data: githubRepo } : fetchCurrentRepo();

export const fetchPRDetail = (prNumber: number, repo: string): Promise<Result<GithubPullPage>> =>
  readGh(
    ['pr', 'view', String(prNumber), '--repo', repo, '--json', `${PR_LIST_FIELDS},body,comments`],
    'PR detail',
    (value) => {
      const raw = parseOrThrow(PullDetailSchema, value, wrongShape);

      const comments = raw.comments.map((comment) => ({
        author: comment.author.login,
        body: comment.body,
        createdAt: comment.createdAt,
      }));

      return { ...parsePR(repo, raw), body: raw.body, comments };
    },
  );

const parseRepo = (value: unknown): GithubRepo => {
  const raw = RepoSchema.parse(value);
  const { owner, name } = splitRepository(raw.nameWithOwner);

  return {
    nameWithOwner: raw.nameWithOwner,
    owner,
    name: name || raw.name,
    description: raw.description,
    isPrivate: raw.isPrivate,
  };
};

export const fetchActionRepos = (): Promise<Result<GithubRepo[]>> =>
  readGh(
    ['repo', 'list', '--json', 'name,nameWithOwner,description,isPrivate', '--limit', '100'],
    'repository list',
    (value) =>
      parseOrThrow(GhListSchema, value, wrongShape)
        .map(parseRepo)
        .sort((a, b) => a.nameWithOwner.localeCompare(b.nameWithOwner)),
  );

export const fetchAllRuns = (repo: string): Promise<Result<GithubRun[]>> =>
  readGh(
    ['run', 'list', '--repo', repo, '--json', ACTION_RUN_FIELDS, '--limit', '50'],
    'workflow runs',
    (value) =>
      parseOrThrow(GhListSchema, value, wrongShape).flatMap(
        (run) => githubRun(repo, parseActionRun(run)) ?? [],
      ),
  );

export const fetchRunJobs = (runId: number, repo: string): Promise<Result<GithubJob[]>> =>
  readGh(['run', 'view', String(runId), '--repo', repo, '--json', 'jobs'], 'run jobs', (value) =>
    parseActionRun(parseOrThrow(JsonObjectSchema, value, wrongShape)).jobs.flatMap(
      (job) => githubJob(job) ?? [],
    ),
  );

export const fetchJobLog = async (jobId: number, repo: string): Promise<Result<string>> => {
  const result = await runGh(['run', 'view', '--repo', repo, '--job', String(jobId), '--log']);

  if (!result.ok) return result;

  return { ok: true, data: result.data };
};

/**
 * Open a PR's diff locally in codediff.nvim's multi-file revision explorer, inside a new multiplexer window.
 * It fetches the PR into FETCH_HEAD only, so no branch or worktree is made and the working tree is
 * untouched. The TUI keeps running in the current tab.
 */
export const openPRDiff = async (prNumber: number, baseRefName: string): Promise<Result> => {
  if (!isInsideTmux()) {
    return {
      ok: false,
      error: 'Not inside tmux or Herdr. Run visor from a multiplexer session to open the PR diff.',
    };
  }

  const base = baseRefName || 'main';
  const quotedOriginBase = singleQuote(`origin/${base}`);
  const quotedBase = singleQuote(base);
  const quotedBaseForMessage = singleQuote(base);

  const script = [
    `echo 'Fetching pull/${prNumber}/head...'`,
    `git fetch --no-tags origin pull/${prNumber}/head`,
    `BASE=$(git merge-base FETCH_HEAD ${quotedOriginBase} 2>/dev/null || git merge-base FETCH_HEAD ${quotedBase})`,
    `if [ -z "$BASE" ]; then echo 'Could not resolve merge base against' ${quotedBaseForMessage}; exit 1; fi`,
    `echo "Opening CodeDiff $BASE...FETCH_HEAD"`,
    `nvim -c "CodeDiff $BASE...FETCH_HEAD"`,
  ].join(' && ');

  const windowId = await tmuxNewWindow('sh', ['-c', script], {
    windowName: `pr-${prNumber}-diff`,
  });

  if (!windowId) {
    return { ok: false, error: 'Failed to open diff in multiplexer window' };
  }

  return { ok: true, data: undefined };
};

export const openPRInBrowser = async (prNumber: number, repo: string): Promise<Result> => {
  const result = await runCapture('gh', ['pr', 'view', String(prNumber), '--repo', repo, '--web']);

  if (result.exitCode !== 0) {
    return { ok: false, error: 'Failed to open PR in browser' };
  }

  return { ok: true, data: undefined };
};

export const approvePR = async (prNumber: number, repo: string): Promise<Result> => {
  const result = await runCapture('gh', [
    'pr',
    'review',
    String(prNumber),
    '--repo',
    repo,
    '--approve',
  ]);

  if (result.exitCode !== 0) {
    const msg = result.stderr.trim() || result.stdout.trim() || 'Failed to approve PR';

    return { ok: false, error: msg };
  }

  return { ok: true, data: undefined };
};

export const openRunInBrowser = async (url: string): Promise<Result> => {
  const result = await runCapture('open', [url]);

  if (result.exitCode !== 0) {
    return { ok: false, error: 'Failed to open in browser' };
  }

  return { ok: true, data: undefined };
};
