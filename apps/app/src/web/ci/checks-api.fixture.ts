import type { GithubPullDetail } from '@visor/shared/github/github';

export const jobUrl = (job: number) =>
  `https://github.com/example/fixture/actions/runs/7/job/${job}`;

export type ChecksApiOptions = {
  running?: boolean;
  failLog?: boolean;
  failPost?: boolean;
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

const pullDetail = (state: State): GithubPullDetail => {
  const jobId = state.running ? 10 : 9;

  return {
    pull: {
      repository: 'example/fixture',
      number: 42,
      title: 'Fixture',
      url: 'https://github.com/example/fixture/pull/42',
      author: 'fixture',
      draft: false,
      state: 'open',
      branch: 'change',
      base: 'main',
      additions: 0,
      deletions: 0,
      review: 'none',
      mergeable: 'unknown',
      checks: state.running ? 'running' : 'failed',
      labels: [],
      updatedAt: OBSERVED_AT,
      stage: 'review',
      statusLabel: 'Open',
      standing: 'waiting',
      reviewStanding: 'ready',
    },
    merge: {
      methods: ['SQUASH'],
      preferred: 'SQUASH',
      status: 'unknown',
      bypass: false,
      head: 'a'.repeat(40),
    },
    reviewers: [],
    viewer: 'fixture',
    body: '',
    labelable: false,
    checks: [
      {
        name: state.jobName ?? 'Unit tests',
        workflow: 'CI',
        state: state.running ? 'running' : 'failed',
        runId: 7,
        jobId,
        url: jobUrl(jobId),
      },
    ],
    comments: [],
    threads: [],
  };
};

const pullRead = (state: State, pathname: string) => {
  const steps = state.longLog ? LONG_STEPS : [{ name: 'Test', failed: true }];

  if (pathname === '/api/github/pulls/example/fixture/42') return Response.json(pullDetail(state));

  if (pathname === '/api/github/runs/example/fixture/7') {
    return Response.json({
      run: {
        repository: 'example/fixture',
        id: 7,
        title: 'Fixture',
        workflow: 'CI',
        branch: 'change',
        event: 'push',
        state: state.running ? 'running' : 'failed',
        url: 'https://github.com/example/fixture/actions/runs/7',
        createdAt: OBSERVED_AT,
      },
      jobs: [
        {
          id: state.running ? 10 : 9,
          name: state.jobName ?? 'Unit tests',
          state: state.running ? 'running' : 'failed',
          steps: steps.map((step) => ({
            name: step.name,
            state: state.running ? 'running' : step.failed ? 'failed' : 'passed',
          })),
        },
      ],
    });
  }

  if (pathname !== '/api/github/jobs/example/fixture/9/log') return undefined;

  if (state.failLog) return failedLog();

  return Response.json({
    text: state.longLog ? LONG_LOG : 'unit\tTest\tfixture log output\n',
    truncated: state.truncated,
  });
};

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
      pullRead(state, url.pathname) ??
      Response.json({ error: 'No live services in this fixture.' }, { status: 404 })
    );
  };

  return { handleRequest, state, writes, reads };
};
