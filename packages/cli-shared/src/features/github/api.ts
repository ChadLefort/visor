import type { Result } from '@visor/cli-shared/types/result';
import { errorMessage } from '@visor/cli-shared/utils/error-message';
import { runCapture } from '@visor/cli-shared/utils/shell';
import { isInsideTmux, tmuxNewWindow } from '@visor/cli-shared/utils/tmux';
import {
  ACTION_RUN_FIELDS,
  GITHUB_MERGEABLE,
  GITHUB_PULL_STATES,
  GITHUB_REVIEW_DECISIONS,
  type GithubCheck,
  type GithubCheckState,
  type GithubJob,
  githubJob,
  type GithubPull,
  type GithubPullDetail,
  type GithubRun,
  githubRun,
  parseActionRun,
  parseGithubCheck,
  splitRepository,
} from '@visor/shared/github';
import { withStage } from '@visor/shared/github-stage';
import { count, list, type Raw, record, strictShape, text } from '@visor/shared/json-shape';
import { singleQuote } from '@visor/shared/shell-quote';

/** A pull request from gh with each of its checks, which visor lists one by one. */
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

// A list or object where gh promised one; the fields inside are read leniently.
const strict = strictShape(() => new Error('gh returned JSON of the wrong shape'));

/** gh's JSON output read by `parse`; a failure says what couldn't be read and why. */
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

const parsePR = (repository: string, raw: Raw): GithubPullChecks => {
  const checks = list(raw.statusCheckRollup).flatMap((check) => parseGithubCheck(check) ?? []);

  const pull: GithubPull = withStage({
    repository,
    number: count(raw.number),
    title: text(raw.title),
    url: text(raw.url),
    author: text(record(raw.author).login),
    draft: raw.isDraft === true,
    state: GITHUB_PULL_STATES[text(raw.state)] ?? 'open',
    branch: text(raw.headRefName),
    base: text(raw.baseRefName),
    additions: count(raw.additions),
    deletions: count(raw.deletions),
    review: GITHUB_REVIEW_DECISIONS[text(raw.reviewDecision)] ?? 'none',
    mergeable: GITHUB_MERGEABLE[text(raw.mergeable)] ?? 'unknown',
    checks: rollupState(checks),
    labels: [],
    updatedAt: text(raw.updatedAt),
  });

  return { pull, checks, changedFiles: count(raw.changedFiles) };
};

const PR_LIST_FIELDS =
  'number,title,state,headRefName,baseRefName,url,author,isDraft,mergeable,reviewDecision,additions,deletions,changedFiles,statusCheckRollup,updatedAt';

const readPRList = (repo: string, filter: string[], what: string) =>
  readGh(
    ['pr', 'list', '--repo', repo, ...filter, '--json', PR_LIST_FIELDS, '--limit', '20'],
    what,
    (value) => strict.list(value).map((pr) => parsePR(repo, record(pr))),
  );

export const fetchMyPRs = (repo: string): Promise<Result<GithubPullChecks[]>> =>
  readPRList(repo, ['--author', '@me'], 'PR list');

export const fetchReviewRequests = (repo: string): Promise<Result<GithubPullChecks[]>> =>
  readPRList(repo, ['--search', 'review-requested:@me'], 'review requests');

/** A branch's newest pull request: its number, whether it's open, merged or closed, and whether it can merge. */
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

/**
 * Each branch's newest pull request in `repo`, by branch, in one call however many branches there
 * are. A branch that never had one is left out.
 */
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
      const found = record(record(strict.record(value).data).repository);

      return Object.fromEntries(
        branches.flatMap((branch, index) => {
          const [newest] = list(record(found[`b${index}`]).nodes);

          return newest
            ? [
                [
                  branch,
                  {
                    number: count(newest.number),
                    state: GITHUB_PULL_STATES[text(newest.state)] ?? 'open',
                    mergeable: GITHUB_MERGEABLE[text(newest.mergeable)] ?? 'unknown',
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

/** The build's own repository, or else this checkout's; never another build's. */
export const buildRepo = async (githubRepo: string | undefined): Promise<Result<string>> =>
  githubRepo ? { ok: true, data: githubRepo } : fetchCurrentRepo();

export const fetchPRDetail = (prNumber: number, repo: string): Promise<Result<GithubPullPage>> =>
  readGh(
    ['pr', 'view', String(prNumber), '--repo', repo, '--json', `${PR_LIST_FIELDS},body,comments`],
    'PR detail',
    (value) => {
      const raw = strict.record(value);

      const comments = list(raw.comments).map((comment) => ({
        author: text(record(comment.author).login),
        body: text(comment.body),
        createdAt: text(comment.createdAt),
      }));

      return { ...parsePR(repo, raw), body: text(raw.body), comments };
    },
  );

const parseRepo = (raw: Raw): GithubRepo => {
  const nameWithOwner = text(raw.nameWithOwner);
  const { owner, name } = splitRepository(nameWithOwner);

  return {
    nameWithOwner,
    owner,
    name: name || text(raw.name),
    description: text(raw.description),
    isPrivate: raw.isPrivate === true,
  };
};

/** The signed-in account's own repositories, for the picker when the build has no fixed one. */
export const fetchActionRepos = (): Promise<Result<GithubRepo[]>> =>
  readGh(
    ['repo', 'list', '--json', 'name,nameWithOwner,description,isPrivate', '--limit', '100'],
    'repository list',
    (value) =>
      strict
        .list(value)
        .map((repo) => parseRepo(record(repo)))
        .sort((a, b) => a.nameWithOwner.localeCompare(b.nameWithOwner)),
  );

export const fetchAllRuns = (repo: string): Promise<Result<GithubRun[]>> =>
  readGh(
    ['run', 'list', '--repo', repo, '--json', ACTION_RUN_FIELDS, '--limit', '50'],
    'workflow runs',
    (value) => strict.list(value).flatMap((run) => githubRun(repo, parseActionRun(run)) ?? []),
  );

export const fetchRunJobs = (runId: number, repo: string): Promise<Result<GithubJob[]>> =>
  readGh(['run', 'view', String(runId), '--repo', repo, '--json', 'jobs'], 'run jobs', (value) =>
    parseActionRun(strict.record(value)).jobs.flatMap((job) => githubJob(job) ?? []),
  );

export const fetchJobLog = async (jobId: number, repo: string): Promise<Result<string>> => {
  const result = await runGh(['run', 'view', '--repo', repo, '--job', String(jobId), '--log']);

  if (!result.ok) return result;

  return { ok: true, data: result.data };
};

/**
 * Open a PR's diff locally in codediff.nvim's multi-file revision explorer, inside a new multiplexer window.
 *
 * Strategy:
 * 1. `git fetch --no-tags origin pull/<N>/head` pulls the PR commits into FETCH_HEAD only.
 *    No branch is created, no worktree, working tree untouched.
 * 2. `git merge-base FETCH_HEAD origin/<baseRef>` finds the point the PR diverged from base.
 * 3. `nvim -c "CodeDiff <base>...FETCH_HEAD"` opens codediff.nvim's multi-file explorer over
 *    the full PR range. Better than `git difftool` per-file for PR review.
 *
 * All steps run in a new multiplexer tab/window so the TUI keeps running in the current tab.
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
