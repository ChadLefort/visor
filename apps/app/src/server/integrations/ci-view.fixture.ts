import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';

import type { CommandRunner } from '~/server/github/commands';

import { createCiViewService } from './ci-view';
import type { CiScope } from './ci-view';

const HEAD = 'a'.repeat(40);

type FixtureMetadata = ReturnType<typeof fixtureMetadata>;

type FixtureState = ReturnType<typeof fixtureState>;

type FixtureCommand = {
  argv: readonly string[];
  timeout?: number;
  cwd?: string;
  env?: Record<string, string>;
};

const fixtureScope = (workspace: string): CiScope => ({
  scopeId: 'execution-1',
  attemptId: 'attempt-1',
  ownerId: 'conversation-1',
  ticketId: 'ticket-1',
  binding: {
    workspace,
    key: 'PROJ-1',
    repo: 'example/fixture',
    pr: 42,
    expectedHead: HEAD,
    expectedBranch: 'PROJ-1-feature',
  },
  env: new NodeExecutionEnv({ cwd: workspace }),
});

const fixtureMetadata = () => {
  const pr: Record<string, unknown> = {
    number: 42,
    url: 'https://github.com/example/fixture/pull/42',
    headRefOid: HEAD,
    headRefName: 'PROJ-1-feature',
    baseRefName: 'main',
    baseRefOid: HEAD,
    state: 'OPEN',
    isCrossRepository: false,
  };

  const runMetadata: Record<string, unknown> = {
    databaseId: 7,
    headSha: HEAD,
    headBranch: 'PROJ-1-feature',
    url: 'https://github.com/example/fixture/actions/runs/7',
    attempt: 1,
  };

  const job: Record<string, unknown> = {
    id: 9,
    run_id: 7,
    run_attempt: 1,
    head_sha: HEAD,
    html_url: 'https://github.com/example/fixture/actions/runs/7/job/9',
    name: 'unit',
    status: 'completed',
    conclusion: 'success',
    steps: [{ number: 1, name: 'Test', status: 'completed', conclusion: 'success' }],
  };

  return { pr, runMetadata, job };
};

const fixtureState = ({ runMetadata, job }: FixtureMetadata) => ({
  origin: 'https://github.com/example/fixture.git',
  runList: [{ ...runMetadata, name: 'CI', status: 'completed', conclusion: 'success' }] as Record<
    string,
    unknown
  >[],
  checks: [{ name: 'unit', workflow: 'CI', bucket: 'pass', state: 'SUCCESS' }] as
    Record<string, unknown>[] | undefined,
  checksStderr: "no checks reported on the 'PROJ-1-feature' branch\n",
  jobs: [job],
  totalJobs: 1,
  log: '\u001b[31mfixture output\u001b[0m\n',
  logExit: 0,
  jobReads: 0,
  logReads: 0,
  logAborted: false,
  intercept: undefined as
    ((argv: readonly string[], context: Context) => Promise<void>) | undefined,
  afterLog: undefined as (() => void) | undefined,
  waitLog: undefined as ((signal: AbortSignal) => Promise<void>) | undefined,
});

const fixtureRunner =
  (
    workspace: string,
    state: FixtureState,
    { pr, runMetadata }: FixtureMetadata,
    commands: FixtureCommand[],
  ): CommandRunner =>
  async (_env, argv, options, ctx) => {
    commands.push({ argv, timeout: options.timeout, cwd: options.cwd, env: options.env });
    await state.intercept?.(argv, ctx);
    ctx.abortSignal?.throwIfAborted();
    let value: unknown;

    if (argv[0] === 'git') {
      if (argv.includes('--show-toplevel')) value = workspace;
      else if (argv.includes('--show-current')) value = 'PROJ-1-feature';
      else if (argv.includes('HEAD^{commit}')) value = HEAD;
      else if (argv.includes('get-url')) value = state.origin;
      else throw new Error('Unexpected fixture Git command.');

      options.onOutput?.(String(value), ctx, { stream: 'stdout' });
    } else if (argv[0] === 'gh') {
      if (argv[1] === 'pr' && argv[2] === 'view') value = pr;
      else if (argv[1] === 'pr' && argv[2] === 'checks') {
        if (!state.checks) {
          options.onOutput?.(state.checksStderr, ctx, { stream: 'stderr' });

          return { ok: true, value: { exitCode: 1 } };
        }

        value = state.checks;
      } else if (argv[1] === 'run' && argv[2] === 'list') value = state.runList;
      else if (argv[1] === 'run' && argv[2] === 'view') value = runMetadata;
      else if (argv[1] === 'api' && argv.at(-1)?.endsWith('/jobs?per_page=50&page=1')) {
        state.jobReads++;
        value = { jobs: state.jobs, total_count: state.totalJobs };
      } else throw new Error('Unexpected fixture GitHub command.');

      options.onOutput?.(JSON.stringify(value), ctx, { stream: 'stdout' });
    } else throw new Error('A fixture must never execute a real client.');

    return { ok: true, value: { exitCode: 0 } };
  };

const fixtureLogReader =
  (state: FixtureState, logs: { repository: string; job: number }[]) =>
  async (repository: string, job: number, signal: AbortSignal) => {
    logs.push({ repository, job });
    state.logReads++;
    signal.addEventListener(
      'abort',
      () => {
        state.logAborted = true;
      },
      { once: true },
    );
    await state.waitLog?.(signal);
    signal.throwIfAborted();
    state.afterLog?.();

    if (state.logExit !== 0) throw new Error('No log.');

    return state.log;
  };

// Import from Bun tests only, never from a browser fixture entrypoint.
export const openCiViewFixture = async (deadlineMs = 2000, cacheMs = 15_000) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-ci-view-'));

  try {
    const workspace = await realpath(directory);
    let current: CiScope | undefined = fixtureScope(workspace);
    const metadata = fixtureMetadata();
    const state = fixtureState(metadata);
    const commands: FixtureCommand[] = [];
    const logs: { repository: string; job: number }[] = [];

    const service = createCiViewService({
      resolveScope: async () => current,
      run: fixtureRunner(workspace, state, metadata, commands),
      readJobLog: fixtureLogReader(state, logs),
      deadlineMs,
      cacheMs,
    });

    let closing: Promise<void> | undefined;

    return {
      service,
      state,
      commands,
      logs,
      workspace,
      ...metadata,
      scope: () => current,
      setScope: (scope: CiScope | undefined) => {
        current = scope;
      },
      close: () => {
        closing ??= service.close().finally(() => rm(workspace, { recursive: true, force: true }));

        return closing;
      },
    };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });

    throw error;
  }
};
