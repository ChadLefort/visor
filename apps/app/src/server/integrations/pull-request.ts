import type { Context } from '@earendil-works/chord/context';
import type { ExecutionEnv } from '@earendil-works/pi-durable/env';
import type { ExternalLink } from '@visor/shared/ci/external-links';
import { githubLink, isGithubRepository } from '@visor/shared/ci/external-links';
import {
  OBJECT_ID,
  parsePullChecks,
  parseWorkflowRuns,
  type PullCheck,
  WORKFLOW_RUN_FIELDS,
  type WorkflowRun,
} from '@visor/shared/github';
import { strictShape, UNSAFE_NAME_CHARACTERS } from '@visor/shared/json-shape';

import {
  type Checkout,
  type CommandRunner,
  readTaskCheckout,
  runBounded,
  runInEnvironment,
} from '@/server/github/commands';

export type PrBinding = {
  workspace: string;
  key: string;
  repo: string;
  pr: number;
  expectedHead: string;
  expectedBranch: string;
  /**
   * Read from GitHub alone: a pull request the worktree doesn't have checked out, like an earlier
   * stacked part or one in another repository.
   */
  remote?: true;
};

export type PrSnapshot = {
  capturedAt: string;
  link?: ExternalLink;
  observedHead: string;
  finalHead: string;
  state: string;
  checks: PullCheck[];
  runs: WorkflowRun[];
  status: 'observed' | 'stale';
};

// Branch and check names are the repository's own: emoji joiners are fine, control characters and
// bidirectional overrides aren't.
const { record, text, positive } = strictShape(
  () => new Error('GitHub returned metadata of the wrong shape.'),
  UNSAFE_NAME_CHARACTERS,
);

const sha = (value: unknown) => {
  const result = text(value, 64);

  if (!OBJECT_ID.test(result)) throw new Error('Invalid GitHub head identity.');

  return result;
};

export const validatePrRequest = (
  repo: string,
  pr: number | undefined,
  expectedHead: string | undefined,
) => {
  if (!isGithubRepository(repo)) throw new Error('Use one explicit GitHub OWNER/REPO.');

  if (pr !== undefined) positive(pr);

  if (expectedHead !== undefined) sha(expectedHead);
};

const PR_FIELDS =
  'number,url,headRefOid,headRefName,baseRefName,baseRefOid,state,isCrossRepository';

type PrInput = Omit<PrBinding, 'pr' | 'expectedHead' | 'expectedBranch'> & {
  pr?: number;
  expectedHead?: string;
  expectedBranch?: string;
};

type GhReader = (args: string[], accepted?: number[]) => Promise<unknown>;

type PrView = Awaited<ReturnType<typeof viewPr>>;

type PrObservation = {
  input: PrInput;
  checkout: Checkout;
  before: PrView;
  after: PrView;
  checks: PullCheck[];
  runs: WorkflowRun[];
};

type RemoteObservation = Omit<PrObservation, 'checkout'>;

const assertOrigin = async (checkout: Checkout, repo: string) => {
  const origin = await checkout.git(['remote', 'get-url', 'origin']);

  const match = origin.match(
    /^(?:https:\/\/github\.com\/|git@github\.com:)([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?$/,
  );

  if (!match || match[1].toLowerCase() !== repo.toLowerCase())
    throw new Error('The approved repository does not match this checkout origin.');
};

// Enough JSON for the 100 workflow runs and 500 checks a PR read takes.
const GH_OUTPUT_LIMIT = 256 * 1024;

const createGh =
  (env: ExecutionEnv, repo: string, cwd: string, context: Context, run: CommandRunner): GhReader =>
  async (args, accepted = [0]) => {
    const result = await runBounded(env, ['gh', ...args, '--repo', `github.com/${repo}`], {
      cwd,
      context,
      run,
      timeout: 30,
      limit: GH_OUTPUT_LIMIT,
    });

    if (result.exitCode === null || !accepted.includes(result.exitCode) || result.truncated)
      throw new Error(
        'GitHub observation unavailable, incomplete, or unauthorized. No repair was attempted.',
      );

    try {
      return JSON.parse(result.stdout) as unknown;
    } catch {
      throw new Error('GitHub returned invalid metadata.');
    }
  };

const viewPr = async (gh: GhReader, repo: string, selector: string) => {
  const raw = record(await gh(['pr', 'view', selector, '--json', PR_FIELDS]));

  if (typeof raw.isCrossRepository !== 'boolean') throw new Error('Invalid GitHub PR flags.');

  return {
    pr: positive(raw.number),
    link: githubLink(raw.url, repo, { pr: positive(raw.number) }),
    head: sha(raw.headRefOid),
    branch: text(raw.headRefName),
    base: text(raw.baseRefName),
    baseHead: sha(raw.baseRefOid),
    crossRepository: raw.isCrossRepository,
    state: text(raw.state),
  };
};

// Each check with the Actions run it came from, when its link names one.
const readChecks = async (gh: GhReader, selector: string) =>
  parsePullChecks(
    await gh(['pr', 'checks', selector, '--json', 'name,state,bucket,workflow,link'], [0, 1, 8]),
  );

// By workflow file, since two can share a name, or by name when GitHub doesn't say which file.
const sameWorkflow = (a: WorkflowRun, b: WorkflowRun) =>
  a.workflow === undefined || b.workflow === undefined
    ? a.name === b.name
    : a.workflow === b.workflow;

/**
 * One push can start a workflow twice on the same head, and the repository's concurrency then
 * cancels the older copy. A cancelled run with a newer run of the same workflow is that copy, not
 * a failure, so it and its checks drop out.
 */
const supersededRuns = (runs: WorkflowRun[]) =>
  new Set(
    runs
      .filter(
        (run) =>
          run.conclusion === 'cancelled' &&
          runs.some((other) => other.id > run.id && sameWorkflow(run, other)),
      )
      .map((run) => run.id),
  );

const readRuns = async (gh: GhReader, repo: string, before: PrView) =>
  parseWorkflowRuns(
    await gh([
      'run',
      'list',
      '--branch',
      before.branch,
      '--commit',
      before.head,
      '--limit',
      '100',
      '--json',
      WORKFLOW_RUN_FIELDS,
    ]),
    repo,
    before.head,
  );

const buildSnapshot = ({ before, after, checks, runs }: RemoteObservation): PrSnapshot => ({
  capturedAt: new Date().toISOString(),
  link: after.link,
  observedHead: before.head,
  finalHead: after.head,
  state: after.state,
  checks,
  runs,
  status: 'observed',
});

// The pull request moved on GitHub while its checks were read, or isn't the one expected.
const movedOnGithub = ({ input, before, after }: RemoteObservation) =>
  Boolean(
    (input.expectedBranch && before.branch !== input.expectedBranch) ||
    before.pr !== after.pr ||
    before.head !== after.head ||
    (input.expectedHead && after.head !== input.expectedHead) ||
    before.branch !== after.branch ||
    before.base !== after.base ||
    before.baseHead !== after.baseHead ||
    after.crossRepository,
  );

const isStale = (observation: PrObservation, finalLocalBranch: string, finalLocalHead: string) =>
  observation.checkout.branch !== finalLocalBranch ||
  observation.checkout.head !== finalLocalHead ||
  movedOnGithub(observation);

/** The pull request's branch isn't the one checked out where it's read, or comes from a fork. */
export class PullRequestBranchError extends Error {
  constructor() {
    super('This PR is not the current ticket branch in the approved repository.');
  }
}

// A pull request's checks and runs, without the runs a later attempt replaced.
const readObserved = async (gh: GhReader, repo: string, before: PrView) => {
  const [listed, observed] = await Promise.all([
    readChecks(gh, String(before.pr)),
    readRuns(gh, repo, before),
  ]);

  const superseded = supersededRuns(observed);

  return {
    runs: observed.filter((run) => !superseded.has(run.id)),
    checks: listed
      .filter(({ run }) => run === undefined || !superseded.has(run))
      .map(({ check }) => check),
  };
};

/**
 * Reads a pull request the worktree doesn't hold, like an earlier stacked part or one in another
 * repository, from GitHub alone. It's stale if it moved on GitHub during the read.
 */
export const captureRemotePullRequest = async (
  env: ExecutionEnv,
  input: PrInput,
  context: Context,
  run: CommandRunner = runInEnvironment,
): Promise<PrSnapshot> => {
  validatePrRequest(input.repo, input.pr, input.expectedHead);

  if (input.pr === undefined) throw new Error('A pull request read from GitHub needs its number.');

  const gh = createGh(env, input.repo, input.workspace, context, run);
  const before = await viewPr(gh, input.repo, String(input.pr));

  if (before.pr !== input.pr) throw new Error('GitHub returned a different PR.');

  // The second look follows the checks on purpose, so a push while they load reads as stale.
  const { checks, runs, after } = await readObserved(gh, input.repo, before).then(
    async (observed) => ({ ...observed, after: await viewPr(gh, input.repo, String(before.pr)) }),
  );

  const observation = { input, before, after, checks, runs };
  const snapshot = buildSnapshot(observation);

  return movedOnGithub(observation) ? { ...snapshot, status: 'stale' } : snapshot;
};

export const capturePullRequest = async (
  env: ExecutionEnv,
  input: PrInput,
  context: Context,
  run: CommandRunner = runInEnvironment,
): Promise<PrSnapshot> => {
  validatePrRequest(input.repo, input.pr, input.expectedHead);

  const checkout = await readTaskCheckout(env, input.workspace, input.key, context, run);

  await assertOrigin(checkout, input.repo);

  const gh = createGh(env, input.repo, checkout.cwd, context, run);
  const before = await viewPr(gh, input.repo, input.pr ? String(input.pr) : checkout.branch);

  if (before.branch !== checkout.branch || before.crossRepository)
    throw new PullRequestBranchError();

  if (input.pr !== undefined && before.pr !== input.pr)
    throw new Error('GitHub returned a different PR.');

  const selector = String(before.pr);

  // These follow the checks on purpose, so a push while they load reads as stale.
  const { checks, runs, after, finalLocalBranch, finalLocalHead } = await readObserved(
    gh,
    input.repo,
    before,
  ).then(async (observed) => {
    const [view, branch, head] = await Promise.all([
      viewPr(gh, input.repo, selector),
      checkout.git(['branch', '--show-current']),
      checkout.git(['rev-parse', '--verify', 'HEAD^{commit}']),
    ]);

    return { ...observed, after: view, finalLocalBranch: branch, finalLocalHead: head };
  });

  const observation: PrObservation = { input, checkout, before, after, checks, runs };
  const snapshot = buildSnapshot(observation);

  return isStale(observation, finalLocalBranch, finalLocalHead)
    ? { ...snapshot, status: 'stale' }
    : snapshot;
};
