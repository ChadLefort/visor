const identity = {
  ticketId: 'PROJ-1',
  scopeId: 'scope-1',
  attemptId: 'attempt-1',
  repo: 'example/fixture',
  pr: 42,
  head: 'a'.repeat(40),
  branch: 'change',
};

export const link = (path: string) => ({
  state: 'available',
  url: `https://github.com/example/fixture${path ? `/${path}` : ''}`,
});

export type ChecksApiOptions = {
  running?: boolean;
  failLog?: boolean;
  failPost?: boolean;
  /** A 30,000-line step between two short ones, instead of one short step. */
  longLog?: boolean;
  truncated?: boolean;
  jobName?: string;
};

const LONG_LOG = [
  ...Array.from({ length: 200 }, (_, index) => `unit\tSetup\tsetup line ${index}\n`),
  ...Array.from(
    { length: 30_000 },
    (_, index) =>
      `unit\tUnit tests\tunit line ${index} é 😀 ${index % 97 === 0 ? 'wrapped text '.repeat(40) : ''}\n`,
  ),
  ...Array.from({ length: 10 }, (_, index) => `unit\tCleanup\tcleanup line ${index}\n`),
].join('');

const LONG_STEPS = [
  { name: 'Setup', failed: false },
  { name: 'Unit tests', failed: true },
  { name: 'Cleanup', failed: false },
];

type State = Required<Omit<ChecksApiOptions, 'jobName'>> & Pick<ChecksApiOptions, 'jobName'>;

const OBSERVED_AT = '2026-11-06T12:00:00.000Z';

const failedLog = () => Response.json({ error: 'Log temporarily unavailable.' }, { status: 502 });

// What a ticket's CI reads, for the run, its jobs and the job's log.
const ticketRead = (state: State, pathname: string) => {
  const check = state.running ? 'running' : 'failed';
  const jobId = state.running ? 10 : 9;
  const steps = state.longLog ? LONG_STEPS : [{ name: 'Test', failed: true }];

  const run = {
    id: 7,
    attempt: state.running ? 2 : 1,
    name: 'CI',
    state: check,
    finished: !state.running,
    link: link('actions/runs/7'),
  };

  const common = { identity, observedAt: OBSERVED_AT };

  if (pathname === '/api/tickets/PROJ-1/ci')
    return Response.json({
      ...common,
      state: 'ready',
      runs: [run],
      checks: [],
      runsTruncated: false,
      pullRequestLink: link('pull/42'),
      repositoryLink: link(''),
    });

  if (pathname.endsWith('/ci/runs/7/jobs'))
    return Response.json({
      ...common,
      runId: 7,
      attempt: run.attempt,
      state: 'ready',
      jobsTruncated: false,
      jobs: [
        {
          id: jobId,
          name: state.jobName ?? 'Unit tests',
          state: check,
          finished: !state.running,
          link: link(`actions/runs/7/job/${jobId}`),
          stepsTruncated: false,
          steps: steps.map((step, index) => ({
            number: index + 1,
            name: step.name,
            state: state.running ? 'running' : step.failed ? 'failed' : 'passed',
          })),
        },
      ],
    });

  if (!pathname.endsWith('/ci/runs/7/jobs/9/log') && !pathname.endsWith('/ci/runs/7/jobs/10/log'))
    return undefined;

  if (state.failLog) return failedLog();

  const log = {
    ...common,
    runId: 7,
    jobId,
    attempt: run.attempt,
    link: link(`actions/runs/7/job/${jobId}`),
  };

  if (state.running)
    return Response.json({
      ...log,
      state: 'unavailable',
      reason: 'The log is ready when the job finishes.',
    });

  return Response.json({
    ...log,
    state: 'available',
    text: state.longLog ? LONG_LOG : 'unit\tTest\tfixture log output\n',
    truncated: state.truncated,
  });
};

// What a pull request's checks read: the run with its jobs, and the job's log.
const pullRead = (state: State, pathname: string) => {
  const steps = state.longLog ? LONG_STEPS : [{ name: 'Test', failed: true }];

  if (pathname === '/api/github/runs/example/fixture/7')
    return Response.json({
      run: {
        repository: 'example/fixture',
        id: 7,
        title: 'Fixture',
        workflow: 'CI',
        branch: 'change',
        event: 'push',
        state: state.running ? 'running' : 'failed',
        url: link('actions/runs/7').url,
        createdAt: OBSERVED_AT,
      },
      jobs: [
        {
          id: state.running ? 10 : 9,
          name: 'Unit tests',
          state: state.running ? 'running' : 'failed',
          steps: steps.map((step) => ({
            name: step.name,
            state: state.running ? 'running' : step.failed ? 'failed' : 'passed',
          })),
        },
      ],
    });

  if (pathname !== '/api/github/jobs/example/fixture/9/log') return undefined;

  if (state.failLog) return failedLog();

  return Response.json({
    text: state.longLog ? LONG_LOG : 'unit\tTest\tfixture log output\n',
    truncated: state.truncated,
  });
};

/**
 * The GitHub reads and re-runs the checks make. A re-run starts the workflow, unless `failPost`
 * refuses it. `state` can change between requests, and `writes` and `reads` record them.
 */
export const checksApi = (options: ChecksApiOptions = {}) => {
  const state: State = {
    running: false,
    failLog: false,
    failPost: false,
    longLog: false,
    truncated: false,
    ...options,
  };

  const writes: { path: string; body: unknown }[] = [];
  const reads: string[] = [];

  const handleRequest = async (request: Request) => {
    const url = new URL(request.url);

    if (!url.pathname.startsWith('/api/')) return undefined;

    if (request.method === 'POST') {
      writes.push({ path: url.pathname, body: await request.text() });

      if (state.failPost) return Response.json({ error: 'Re-run refused.' }, { status: 502 });

      state.running = true;

      return Response.json({ ok: true });
    }

    reads.push(url.pathname + url.search);

    return (
      ticketRead(state, url.pathname) ??
      pullRead(state, url.pathname) ??
      Response.json({ error: 'No live services in this fixture.' }, { status: 404 })
    );
  };

  return { handleRequest, state, writes, reads };
};
