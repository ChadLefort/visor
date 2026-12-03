import type { Context } from '@earendil-works/chord/context';
import { BACKGROUND_CONTEXT, withAbortSignal } from '@earendil-works/chord/context';
import type { ExecutionEnv, ShellExecOptions } from '@earendil-works/pi-durable/env';
import { getLogger } from '@logtape/logtape';
import { githubLink, repositoryLink, unavailableLink } from '@visor/shared/ci/external-links';
import type { CiIdentity, CiJob, CiJobsView, CiLogView, CiView } from '@visor/shared/ci/view';
import {
  ACTION_STEPS_LIMIT,
  checkState,
  GithubCheckStateSchema,
} from '@visor/shared/github/github';
import type { ActionJob } from '@visor/shared/github/github';
import { PositiveIdSchema, shownText, UNSAFE_NAME_CHARACTERS } from '@visor/shared/shown-text';
import { JsonObjectSchema, keepValid, parseOrThrow, reportOnce } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { abortable } from '~/server/cache/promises';
import { readActionJobs, readActionRun } from '~/server/github/actions';
import {
  CI_READ_DEADLINE_MS,
  cleanJobLog,
  COMMAND_OUTPUT_LIMIT,
  runInEnvironment,
  withGhEnvironment,
} from '~/server/github/commands';
import type { CommandRunner } from '~/server/github/commands';

import { createCiReadCache } from './ci-read-cache';
import {
  capturePullRequest,
  captureRemotePullRequest,
  PullRequestBranchError,
  validatePrRequest,
} from './pull-request';
import type { PrBinding, PrSnapshot } from './pull-request';

export type CiScope = {
  scopeId: string;
  attemptId: string;
  ownerId: string;
  ticketId: string;
  pull?: string;
  binding: PrBinding;
  env: ExecutionEnv;
};

export type CiViewDependencies = {
  resolveScope: (ticketId: string, context: Context, pull?: string) => Promise<CiScope | undefined>;
  run?: CommandRunner;
  readJobLog: (repository: string, job: number, signal: AbortSignal) => Promise<string>;
  cacheMs?: number;
  deadlineMs?: number;
};

export class CiViewError extends Error {
  constructor(
    readonly code: 'unavailable' | 'stale' | 'invalid-request',
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'CiViewError';
  }
}

// The cause says what went wrong; the message stays fixed, since gh's own text can echo request
// details.
const invalid = (cause?: unknown) =>
  new CiViewError('unavailable', 'CI metadata is incomplete or invalid.', { cause });

const otherBranch = () =>
  new CiViewError(
    'unavailable',
    "The directory this works in isn't on the pull request's branch, so its checks can't be read here.",
  );

const stale = () =>
  new CiViewError(
    'stale',
    'The owned ticket, PR, head, run or job changed. Refresh its authoritative binding.',
  );

// Job and step names are the repository's own, like the checks': emoji joiners are fine, overrides aren't.
const NameSchema = shownText(300, UNSAFE_NAME_CHARACTERS);

const wrongShape = () => invalid('GitHub returned metadata of the wrong shape.');

const shownName = (value: unknown) => parseOrThrow(NameSchema, value, wrongShape);

const positive = (value: number) =>
  parseOrThrow(
    PositiveIdSchema,
    value,
    () => new CiViewError('invalid-request', 'CI IDs must be positive safe integers.'),
  );

const metadataId = (value: unknown) => parseOrThrow(PositiveIdSchema, value, () => invalid());

const StepSchema = z.object({
  number: PositiveIdSchema,
  name: NameSchema,
  state: GithubCheckStateSchema,
});

const logger = getLogger(['visor', 'integrations', 'ci-view']);

const reportLeftOut = reportOnce();

const identity = (scope: CiScope): CiIdentity => ({
  ticketId: scope.ticketId,
  scopeId: scope.scopeId,
  attemptId: scope.attemptId,
  repo: scope.binding.repo,
  pr: scope.binding.pr,
  head: scope.binding.expectedHead,
  branch: scope.binding.expectedBranch,
});

const scopeKey = (scope: CiScope) =>
  JSON.stringify({
    scopeId: scope.scopeId,
    attemptId: scope.attemptId,
    ownerId: scope.ownerId,
    ticketId: scope.ticketId,
    ...scope.binding,
  });

const MAX_METADATA_BYTES = 256 * 1024;

// A log can run to 8 MiB, so the cache keeps about 64 MiB of text, not just 64 logs.
const LOG_CACHE_BUDGET = {
  maxSize: 64 * 1024 * 1024,
  sizeOf: (view: CiLogView) => Math.max(1, view.state === 'available' ? view.text.length : 0),
};

type CiService = {
  dependencies: CiViewDependencies;
  lifetime: AbortController;
  activeCommands: Set<ReturnType<CommandRunner>>;
  activeScopes: Set<ReturnType<CiViewDependencies['resolveScope']>>;
  run: CommandRunner;
  readLog: CiViewDependencies['readJobLog'];
  snapshotCache: ReturnType<typeof createCiReadCache<{ snapshot: PrSnapshot; view: CiView }>>;
  jobsCache: ReturnType<typeof createCiReadCache<CiJobsView>>;
  logCache: ReturnType<typeof createCiReadCache<CiLogView>>;
  deadlineMs: number;
};

const createRun =
  (
    dependencies: CiViewDependencies,
    lifetime: AbortController,
    activeCommands: CiService['activeCommands'],
  ): CommandRunner =>
  (env, argv, options, context) => {
    lifetime.signal.throwIfAborted();
    context.abortSignal?.throwIfAborted();

    const pending = (dependencies.run ?? runInEnvironment)(
      env,
      argv,
      withGhEnvironment(argv, options),
      context,
    );

    activeCommands.add(pending);
    pending.then(
      () => activeCommands.delete(pending),
      () => activeCommands.delete(pending),
    );

    return pending;
  };

const assertBounds = (cacheMs: number, deadlineMs: number) => {
  if (
    !Number.isFinite(cacheMs) ||
    cacheMs < 1000 ||
    cacheMs > 60_000 ||
    !Number.isFinite(deadlineMs) ||
    deadlineMs <= 0 ||
    deadlineMs > 120_000
  ) {
    throw new Error('CI reads require bounded caching and total deadlines.');
  }
};

const resolveOwned = async (
  service: CiService,
  ticketId: string,
  context: Context,
  pull?: string,
) => {
  try {
    const pending = service.dependencies.resolveScope(ticketId, context, pull);

    service.activeScopes.add(pending);
    pending.then(
      () => service.activeScopes.delete(pending),
      () => service.activeScopes.delete(pending),
    );

    return await abortable(pending, context.abortSignal);
  } catch {
    context.abortSignal?.throwIfAborted();
    throw new CiViewError(
      'unavailable',
      'The authoritative ticket execution scope is unavailable.',
    );
  }
};

const resolve = async (
  service: CiService,
  ticketId: string,
  context: Context,
  pull?: string,
): Promise<CiScope> => {
  context.abortSignal?.throwIfAborted();

  if (!ticketId || ticketId.length > 200 || /\p{Cc}/u.test(ticketId)) {
    throw new CiViewError('invalid-request', 'A ticket identity is required.');
  }

  const scope = await resolveOwned(service, ticketId, context, pull);

  if (!scope) {
    throw new CiViewError('unavailable', 'No owned live PR binding is available for this ticket.');
  }

  if (
    scope.ticketId !== ticketId ||
    scope.pull !== pull ||
    !scope.scopeId ||
    !scope.attemptId ||
    !scope.ownerId ||
    !scope.binding.expectedBranch
  ) {
    throw stale();
  }

  validatePrRequest(scope.binding.repo, scope.binding.pr, scope.binding.expectedHead);

  return { ...scope, binding: { ...scope.binding } };
};

const sameScope = async (service: CiService, scope: CiScope, context: Context) => {
  if (scopeKey(await resolve(service, scope.ticketId, context, scope.pull)) !== scopeKey(scope)) {
    throw stale();
  }
};

type CommandOutput = { output: Buffer; stderrBytes: number; truncated: boolean };

const collectOutput =
  (
    collected: CommandOutput,
    signal: AbortSignal,
    outputLimit: AbortController,
  ): NonNullable<ShellExecOptions['onOutput']> =>
  (chunk, _context, info) => {
    if (signal.aborted) return;

    const bytes = Buffer.from(chunk);

    if (info.stream === 'stderr') {
      collected.stderrBytes += bytes.length;

      if (collected.stderrBytes > COMMAND_OUTPUT_LIMIT) outputLimit.abort();

      return;
    }

    collected.output = Buffer.concat([collected.output, bytes]);

    if (collected.output.length <= MAX_METADATA_BYTES) return;

    collected.truncated = true;
    outputLimit.abort();
  };

const command = async (service: CiService, scope: CiScope, args: string[], context: Context) => {
  context.abortSignal?.throwIfAborted();

  const collected: CommandOutput = { output: Buffer.alloc(0), stderrBytes: 0, truncated: false };
  const outputLimit = new AbortController();

  const signal = AbortSignal.any([
    ...(context.abortSignal ? [context.abortSignal] : []),
    outputLimit.signal,
  ]);

  const commandContext = withAbortSignal(signal, context);
  let succeeded: boolean;

  try {
    const result = await abortable(
      service.run(
        scope.env,
        ['gh', ...args],
        {
          cwd: scope.binding.workspace,
          timeout: 10,
          onOutput: collectOutput(collected, signal, outputLimit),
        },
        commandContext,
      ),
      signal,
    );

    succeeded = result.ok && result.value.exitCode === 0;
  } catch (error) {
    context.abortSignal?.throwIfAborted();

    throw invalid(error);
  }

  context.abortSignal?.throwIfAborted();

  if (!succeeded || collected.truncated || collected.stderrBytes > COMMAND_OUTPUT_LIMIT) {
    throw invalid({ argv: args.slice(0, 2), succeeded, truncated: collected.truncated });
  }

  return { text: new TextDecoder().decode(collected.output) };
};

const json = async (
  service: CiService,
  scope: CiScope,
  args: string[],
  context: Context,
): Promise<unknown> => {
  const output = await command(service, scope, args, context);

  try {
    return JSON.parse(output.text) as unknown;
  } catch {
    throw invalid('gh printed something other than JSON.');
  }
};

const repoArgs = (scope: CiScope) => ['--repo', `github.com/${scope.binding.repo}`];

const verifyPr = async (service: CiService, scope: CiScope, context: Context) => {
  const pr = parseOrThrow(
    JsonObjectSchema,
    await json(
      service,
      scope,
      [
        'pr',
        'view',
        String(scope.binding.pr),
        '--json',
        'number,url,headRefOid,headRefName,isCrossRepository,state',
        ...repoArgs(scope),
      ],
      context,
    ),
    wrongShape,
  );

  if (
    pr.number !== scope.binding.pr ||
    pr.headRefOid !== scope.binding.expectedHead ||
    pr.headRefName !== scope.binding.expectedBranch ||
    pr.isCrossRepository !== false ||
    pr.state !== 'OPEN' ||
    githubLink(pr.url, scope.binding.repo, { pr: scope.binding.pr }).state !== 'available'
  ) {
    throw stale();
  }
};

const viewState = (runs: number, checks: number): CiView['state'] => {
  if (runs >= 100) return 'partial';

  return runs || checks ? 'ready' : 'empty';
};

const snapshotView = (
  scope: CiScope,
  captured: PrSnapshot,
  pullRequestLink: CiView['pullRequestLink'],
): CiView => {
  const runs = captured.runs.map((item) => ({
    id: item.id,
    attempt: item.attempt ?? null,
    name: item.name,
    state: checkState(item.status, item.conclusion),
    finished: item.status === 'completed',
    link: item.link ?? unavailableLink('No matching run URL was observed.'),
  }));

  return {
    identity: identity(scope),
    observedAt: captured.capturedAt,
    state: viewState(runs.length, captured.checks.length),
    runs,
    runsTruncated: runs.length >= 100,
    checks: captured.checks.map((check) => ({
      ...check,
      link: check.link ?? unavailableLink('No verified Actions job is available.'),
      logs: 'unavailable',
    })),
    pullRequestLink,
    repositoryLink: repositoryLink(scope.binding.repo),
  };
};

const captureSnapshot = async (service: CiService, scope: CiScope, signal: AbortSignal) => {
  const ctx = withAbortSignal(signal, BACKGROUND_CONTEXT);
  let captured: PrSnapshot;

  try {
    // One the worktree doesn't hold is read from GitHub alone; the current one against the worktree.
    const capture = scope.binding.remote ? captureRemotePullRequest : capturePullRequest;

    captured = await capture(scope.env, scope.binding, ctx, service.run);
  } catch (error) {
    ctx.abortSignal?.throwIfAborted();
    throw error instanceof PullRequestBranchError ? otherBranch() : invalid(error);
  }

  if (
    captured.status === 'stale' ||
    captured.state !== 'OPEN' ||
    captured.observedHead !== scope.binding.expectedHead ||
    captured.finalHead !== scope.binding.expectedHead ||
    captured.link?.state !== 'available'
  ) {
    throw stale();
  }

  await sameScope(service, scope, ctx);

  return { snapshot: captured, view: snapshotView(scope, captured, captured.link) };
};

const readSnapshot = async (
  service: CiService,
  scope: CiScope,
  context: Context,
  refresh = false,
) =>
  service.snapshotCache(
    scopeKey(scope),
    context,
    (signal) => captureSnapshot(service, scope, signal),
    refresh,
  );

const readRunAttempt = async (
  service: CiService,
  scope: CiScope,
  runId: number,
  observedAttempt: PrSnapshot['runs'][number]['attempt'],
  context: Context,
) => {
  const metadata = await readActionRun(
    (args) => json(service, scope, args, context),
    `github.com/${scope.binding.repo}`,
    runId,
  );

  const attempt = metadataId(metadata.attempt);

  if (
    metadata.id !== runId ||
    metadata.head !== scope.binding.expectedHead ||
    metadata.branch !== scope.binding.expectedBranch ||
    (observedAttempt !== undefined && attempt !== observedAttempt) ||
    githubLink(metadata.url, scope.binding.repo, { run: runId }).state !== 'available'
  ) {
    throw stale();
  }

  return attempt;
};

const readJobsPage = async (
  service: CiService,
  scope: CiScope,
  runId: number,
  attempt: number,
  context: Context,
) => {
  try {
    return await readActionJobs(
      (args) => json(service, scope, args, context),
      scope.binding.repo,
      runId,
      attempt,
    );
  } catch (error) {
    context.abortSignal?.throwIfAborted();
    throw invalid(error);
  }
};

const parseSteps = (job: ActionJob) => {
  if (job.invalidSteps || (job.steps !== null && job.steps.length > 1000)) throw invalid();

  if (job.steps === null) return { steps: null, stepsTruncated: false };

  let dropped = false;

  const steps = keepValid(
    job.steps.slice(0, ACTION_STEPS_LIMIT),
    StepSchema,
    ({ index, problem }) => {
      dropped = true;
      reportLeftOut([job.id, index, problem], () => {
        logger.warning('CI step {index} was left out: {problem}', { index, problem });
      });
    },
  );

  if (new Set(steps.map((step) => step.number)).size !== steps.length) throw invalid();

  return { steps, stepsTruncated: dropped || job.steps.length > ACTION_STEPS_LIMIT };
};

const parseJob = (
  scope: CiScope,
  runId: number,
  attempt: number,
  seen: Set<number>,
  job: ActionJob,
): CiJob => {
  const id = metadataId(job.id);
  const link = githubLink(job.url, scope.binding.repo, { run: runId, job: id });

  if (
    seen.has(id) ||
    job.runId !== runId ||
    job.head !== scope.binding.expectedHead ||
    (job.attempt !== undefined && job.attempt !== attempt) ||
    link.state !== 'available'
  ) {
    throw stale();
  }

  seen.add(id);

  const { steps, stepsTruncated } = parseSteps(job);

  return {
    id,
    name: shownName(job.name),
    link,
    state: job.state,
    finished: job.finished,
    steps,
    stepsTruncated,
  };
};

const jobsState = (jobs: CiJob[], jobsTruncated: boolean): CiJobsView['state'] => {
  if (jobsTruncated || jobs.some((job) => job.stepsTruncated || job.steps === null)) {
    return 'partial';
  }

  return jobs.length ? 'ready' : 'empty';
};

const readJobs = async (
  service: CiService,
  scope: CiScope,
  runId: number,
  context: Context,
): Promise<CiJobsView> => {
  const observed = (await readSnapshot(service, scope, context)).snapshot.runs.find(
    (item) => item.id === runId,
  );

  if (
    !observed ||
    observed.head !== scope.binding.expectedHead ||
    observed.link?.state !== 'available'
  ) {
    throw stale();
  }

  // The run list gives the attempt, so the jobs read alongside the run and PR checks; each job
  // names its run, attempt and head, which parseJob holds to the observed ones.
  const known = observed.attempt;

  const [attempt, data] = await Promise.all([
    readRunAttempt(service, scope, runId, known, context),
    known === undefined ? undefined : readJobsPage(service, scope, runId, known, context),
    verifyPr(service, scope, context),
    sameScope(service, scope, context),
  ]);

  const page = data ?? (await readJobsPage(service, scope, runId, attempt, context));
  const seen = new Set<number>();
  const jobs = page.jobs.map((value) => parseJob(scope, runId, attempt, seen, value));

  const jobsTruncated = page.totalCount > jobs.length;

  return {
    identity: identity(scope),
    observedAt: new Date().toISOString(),
    runId,
    attempt,
    jobs,
    jobsTruncated,
    state: jobsState(jobs, jobsTruncated),
  };
};

const readCachedJobs = (
  service: CiService,
  scope: CiScope,
  runId: number,
  context: Context,
  refresh = false,
) =>
  service.jobsCache(
    `${scopeKey(scope)}:${runId}`,
    context,
    (signal) => readJobs(service, scope, runId, withAbortSignal(signal, BACKGROUND_CONTEXT)),
    refresh,
  );

const requestContext = (service: CiService, context: Context) =>
  withAbortSignal(
    AbortSignal.any([
      ...(context.abortSignal ? [context.abortSignal] : []),
      service.lifetime.signal,
      AbortSignal.timeout(service.deadlineMs),
    ]),
    context,
  );

const readLogText = async (
  service: CiService,
  scope: CiScope,
  jobId: number,
  signal: AbortSignal,
) => {
  try {
    return cleanJobLog(await abortable(service.readLog(scope.binding.repo, jobId, signal), signal));
  } catch {
    // Unavailable or expired logs produce the fixed unavailable view below.

    signal.throwIfAborted();
  }
};

const readLogView = async (
  service: CiService,
  scope: CiScope,
  runId: number,
  jobId: number,
  signal: AbortSignal,
): Promise<CiLogView> => {
  const readContext = withAbortSignal(signal, BACKGROUND_CONTEXT);
  // The jobs the dialog just listed; the read after the log catches any drift.
  const before = await readCachedJobs(service, scope, runId, readContext);
  const job = before.jobs.find((item) => item.id === jobId);

  if (!job) throw stale();

  const common = {
    identity: identity(scope),
    observedAt: new Date().toISOString(),
    runId,
    jobId,
    attempt: before.attempt,
    link: job.link,
  };

  if (!job.finished) {
    return {
      ...common,
      state: 'unavailable',
      reason:
        'Logs are not available for this queued, running or unknown job. Open GitHub for live output.',
    };
  }

  // Only expose the log after a fresh job read attests the same run attempt.
  const output = await readLogText(service, scope, jobId, signal).then(async (log) => {
    const after = await readJobs(service, scope, runId, readContext);

    if (before.attempt !== after.attempt || !after.jobs.some((item) => item.id === jobId)) {
      throw stale();
    }

    return log;
  });

  if (output === undefined) {
    return {
      ...common,
      state: 'unavailable',
      reason: 'GitHub job logs are unavailable or expired. Open the job on GitHub.',
    };
  }

  return {
    ...common,
    observedAt: new Date().toISOString(),
    state: 'available',
    ...output,
  };
};

const readCiView = async (
  service: CiService,
  ticketId: string,
  context: Context,
  pull?: string,
  refresh = false,
) => {
  const ctx = requestContext(service, context);
  const scope = await resolve(service, ticketId, ctx, pull);
  const result = await readSnapshot(service, scope, ctx, refresh);

  await sameScope(service, scope, ctx);

  return result.view;
};

const readCiJobs = async (
  service: CiService,
  ticketId: string,
  runId: number,
  context: Context,
  pull?: string,
  refresh = false,
) => {
  positive(runId);

  const ctx = requestContext(service, context);
  const scope = await resolve(service, ticketId, ctx, pull);
  const result = await readCachedJobs(service, scope, runId, ctx, refresh);

  await sameScope(service, scope, ctx);

  return result;
};

type CiLogReadOptions = { refresh?: boolean; pull?: string };

const readCiLog = async (
  service: CiService,
  ticketId: string,
  runId: number,
  jobId: number,
  context: Context,
  { refresh, pull }: CiLogReadOptions,
) => {
  positive(runId);
  positive(jobId);

  const ctx = requestContext(service, context);
  const scope = await resolve(service, ticketId, ctx, pull);

  const result = await service.logCache(
    `${scopeKey(scope)}:${runId}:${jobId}`,
    ctx,
    (signal) => readLogView(service, scope, runId, jobId, signal),
    refresh,
  );

  await sameScope(service, scope, ctx);

  return result;
};

const closeService = async (service: CiService) => {
  service.lifetime.abort(new DOMException('CI observation service closed.', 'AbortError'));
  await Promise.all([
    service.snapshotCache.close(),
    service.jobsCache.close(),
    service.logCache.close(),
  ]);
  await Promise.allSettled([...service.activeScopes, ...service.activeCommands]);
};

export const createCiViewService = (dependencies: CiViewDependencies) => {
  const lifetime = new AbortController();
  const activeCommands: CiService['activeCommands'] = new Set();
  const cacheMs = dependencies.cacheMs ?? 15_000;
  const deadlineMs = dependencies.deadlineMs ?? CI_READ_DEADLINE_MS;
  let closing: Promise<void> | undefined;

  assertBounds(cacheMs, deadlineMs);

  const service: CiService = {
    dependencies,
    lifetime,
    activeCommands,
    activeScopes: new Set(),
    run: createRun(dependencies, lifetime, activeCommands),
    readLog: dependencies.readJobLog,
    snapshotCache: createCiReadCache<{ snapshot: PrSnapshot; view: CiView }>(cacheMs, deadlineMs),
    jobsCache: createCiReadCache<CiJobsView>(cacheMs, deadlineMs),
    logCache: createCiReadCache<CiLogView>(cacheMs, deadlineMs, LOG_CACHE_BUDGET),
    deadlineMs,
  };

  return {
    close: () => {
      if (!closing) closing = closeService(service);

      return closing;
    },
    view: (ticketId: string, context: Context, pull?: string, refresh = false): Promise<CiView> =>
      readCiView(service, ticketId, context, pull, refresh),
    jobs: (
      ticketId: string,
      runId: number,
      context: Context,
      pull?: string,
      refresh = false,
    ): Promise<CiJobsView> => readCiJobs(service, ticketId, runId, context, pull, refresh),
    log: (
      ticketId: string,
      runId: number,
      jobId: number,
      context: Context,
      options: CiLogReadOptions = {},
    ): Promise<CiLogView> => readCiLog(service, ticketId, runId, jobId, context, options),
  };
};
