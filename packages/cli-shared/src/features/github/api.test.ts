import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';

import type { GithubPullPage } from '@visor/cli-shared/features/github/api';
import { singleQuote } from '@visor/shared/terminal/shell-quote';

await mock.module('@visor/cli-shared/process/shell', () => ({
  runCapture: mock(),
}));

const { expectOkResult, mockCommandResult } =
  await import('@visor/cli-shared/command-test.fixture');

beforeEach(() => {
  mock.clearAllMocks();
});

const {
  buildRepo,
  fetchActionRepos,
  fetchAllRuns,
  fetchBranchPulls,
  fetchJobLog,
  fetchMyPRs,
  fetchPRDetail,
  fetchReviewRequests,
  fetchRunJobs,
  openPRDiff,
  openPRInBrowser,
  openRunInBrowser,
} = await import('@visor/cli-shared/features/github/api');

const REPO = 'acme/app';

const mockRunCapture = async () => {
  const { runCapture } = await import('@visor/cli-shared/process/shell');

  return runCapture as ReturnType<typeof mock>;
};

const makeCheckRun = (
  name: string,
  conclusion = 'SUCCESS',
  overrides: Record<string, unknown> = {},
) => ({
  __typename: 'CheckRun',
  name,
  status: 'COMPLETED',
  conclusion,
  workflowName: 'Pull Request',
  ...overrides,
});

const makeStatusContext = (context: string, state = 'SUCCESS') => ({
  __typename: 'StatusContext',
  context,
  state,
  startedAt: '2026-04-02T20:34:40Z',
});

const makePRJson = (overrides: Record<string, unknown> = {}) => ({
  number: 567,
  title: 'PROJ-4338: Fix the thing',
  state: 'OPEN',
  headRefName: 'PROJ-4338-fix-the-thing',
  baseRefName: 'main',
  url: 'https://github.com/acme/app/pull/567',
  isDraft: false,
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'BEHIND',
  reviewDecision: 'REVIEW_REQUIRED',
  additions: 100,
  deletions: 50,
  changedFiles: 10,
  statusCheckRollup: [
    makeCheckRun('lint'),
    makeCheckRun('unit-tests'),
    makeStatusContext('Storybook Publish'),
  ],
  ...overrides,
});

const mockGhSuccess = async (payload: unknown) => {
  const mock = await mockRunCapture();

  mockCommandResult(mock, { exitCode: 0, stdout: JSON.stringify(payload), stderr: '' });

  return mock;
};

const loadPrDetail = async (overrides: Record<string, unknown> = {}): Promise<GithubPullPage> => {
  await mockGhSuccess(makePRJson({ body: '', comments: [], ...overrides }));

  return expectOkResult(await fetchPRDetail(567, REPO));
};

describe('buildRepo', () => {
  it('keeps the build’s own repository without asking gh', async () => {
    const mock = await mockRunCapture();

    expect(expectOkResult(await buildRepo('example/app'))).toBe('example/app');
    expect(mock).not.toHaveBeenCalled();
  });

  it('falls back to the checkout’s remote, never another repository', async () => {
    const mock = await mockRunCapture();

    mockCommandResult(mock, { exitCode: 0, stdout: 'example/repo\n', stderr: '' });

    expect(expectOkResult(await buildRepo(undefined))).toBe('example/repo');
    expect(mock).toHaveBeenCalledWith('gh', [
      'repo',
      'view',
      '--json',
      'nameWithOwner',
      '--jq',
      '.nameWithOwner',
    ]);
  });

  it('fails outside a GitHub checkout instead of picking a repository', async () => {
    const mock = await mockRunCapture();

    mockCommandResult(mock, { exitCode: 1, stdout: '', stderr: 'no git remotes found' });

    expect(await buildRepo(undefined)).toEqual({ ok: false, error: 'no git remotes found' });
  });
});

describe('fetchActionRepos', () => {
  it('lists the signed-in account’s own repositories', async () => {
    const mock = await mockGhSuccess([
      { name: 'app', nameWithOwner: 'example/app', description: '', isPrivate: true },
    ]);

    expect(expectOkResult(await fetchActionRepos()).map(({ owner }) => owner)).toEqual(['example']);
    expect(mock).toHaveBeenCalledWith('gh', expect.not.arrayContaining(['acme']));
  });
});

describe('fetchBranchPulls', () => {
  const nodes = (...pulls: { number: number; state: string; mergeable: string }[]) => ({
    nodes: pulls,
  });

  it("reads every branch's newest pull request in one call", async () => {
    const mock = await mockGhSuccess({
      data: {
        repository: {
          b0: nodes({ number: 41, state: 'MERGED', mergeable: 'UNKNOWN' }),
          b1: nodes({ number: 44, state: 'OPEN', mergeable: 'MERGEABLE' }),
          b2: nodes({ number: 38, state: 'CLOSED', mergeable: 'CONFLICTING' }),
          b3: nodes(),
        },
      },
    });

    const branches = ['cake-countdown', 'cube-prices', 'old-idea', 'never-pushed'];

    expect(expectOkResult(await fetchBranchPulls(REPO, branches))).toEqual({
      'cake-countdown': { number: 41, state: 'merged', mergeable: 'unknown' },
      'cube-prices': { number: 44, state: 'open', mergeable: 'mergeable' },
      'old-idea': { number: 38, state: 'closed', mergeable: 'conflicting' },
    });
    expect(mock).toHaveBeenCalledTimes(1);

    const [command, args] = mock.mock.calls[0] as [string, string[]];

    expect(command).toBe('gh');
    expect(args.slice(0, 2)).toEqual(['api', 'graphql']);
    // Names travel as variables, so one with a quote in it can't change the query.
    expect(args).toEqual(
      expect.arrayContaining(['owner=acme', 'name=app', 'b0=cake-countdown', 'b3=never-pushed']),
    );
    expect(args.find((arg) => arg.startsWith('query='))).not.toContain('cake-countdown');
  });

  it('asks gh nothing when there are no branches', async () => {
    const mock = await mockRunCapture();

    expect(expectOkResult(await fetchBranchPulls(REPO, []))).toEqual({});
    expect(mock).not.toHaveBeenCalled();
  });

  it("passes on gh's own error", async () => {
    const mock = await mockRunCapture();

    mockCommandResult(mock, { exitCode: 1, stdout: '', stderr: 'gh: not logged in\n' });

    expect(await fetchBranchPulls(REPO, ['cake-countdown'])).toEqual({
      ok: false,
      error: 'gh: not logged in',
    });
  });
});

describe('fetchMyPRs', () => {
  it('reads pull requests in the shape the app shows, with each check', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 0, stdout: JSON.stringify([makePRJson()]), stderr: '' });

    const result = expectOkResult(await fetchMyPRs(REPO));

    expect(result).toHaveLength(1);
    expect(result[0].pull).toMatchObject({
      repository: REPO,
      number: 567,
      title: 'PROJ-4338: Fix the thing',
      state: 'open',
      branch: 'PROJ-4338-fix-the-thing',
      base: 'main',
      review: 'required',
      mergeable: 'mergeable',
      checks: 'passed',
    });
    expect(result[0].checks.map((check) => check.state)).toEqual(['passed', 'passed', 'passed']);
    expect(result[0].changedFiles).toBe(10);
  });

  it('fails the checks on any failure, and keeps them running while any is unfinished', async () => {
    const mock = await mockRunCapture();

    const rollup = async (...statusCheckRollup: unknown[]) => {
      mock.mockResolvedValue({
        exitCode: 0,
        stdout: JSON.stringify([makePRJson({ statusCheckRollup })]),
        stderr: '',
      });

      return expectOkResult(await fetchMyPRs(REPO))[0].pull.checks;
    };

    expect(await rollup()).toBe('none');
    expect(await rollup(makeCheckRun('a'), makeCheckRun('b', 'SKIPPED'))).toBe('passed');
    expect(await rollup(makeCheckRun('a', 'CANCELLED'), makeCheckRun('b', 'SKIPPED'))).toBe(
      'neutral',
    );
    expect(
      await rollup(makeCheckRun('a', '', { status: 'IN_PROGRESS' }), makeCheckRun('b', 'FAILURE')),
    ).toBe('failed');
    expect(await rollup(makeCheckRun('a'), makeCheckRun('b', '', { status: 'QUEUED' }))).toBe(
      'running',
    );
    expect(await rollup(makeStatusContext('deploy', 'PENDING'))).toBe('running');
    expect(await rollup(makeStatusContext('deploy', 'ERROR'))).toBe('failed');
  });

  it("leaves what GitHub hasn't decided unknown rather than ready", async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({
      exitCode: 0,
      stdout: JSON.stringify([
        makePRJson({ reviewDecision: '', mergeable: 'UNKNOWN' }),
        makePRJson({ reviewDecision: 'CHANGES_REQUESTED', mergeable: 'CONFLICTING' }),
      ]),
      stderr: '',
    });

    const [undecided, blocked] = expectOkResult(await fetchMyPRs(REPO));

    expect(undecided.pull).toMatchObject({ review: 'none', mergeable: 'unknown' });
    expect(blocked.pull).toMatchObject({ review: 'changes', mergeable: 'conflicting' });
  });

  it('passes correct args to gh CLI', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 0, stdout: '[]', stderr: '' });

    await fetchMyPRs(REPO);

    expect(mock).toHaveBeenCalledWith(
      'gh',
      expect.arrayContaining(['pr', 'list', '--repo', 'acme/app', '--author', '@me']),
    );
  });

  it('returns error on failure', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 1, stdout: '', stderr: 'auth failed' });

    const result = await fetchMyPRs(REPO);

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.error).toBe('auth failed');
  });

  it('returns error on invalid JSON', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 0, stdout: 'nope', stderr: '' });

    const result = await fetchMyPRs(REPO);

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.error).toStartWith('Failed to parse PR list: ');
  });

  it('handles empty statusCheckRollup', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({
      exitCode: 0,
      stdout: JSON.stringify([makePRJson({ statusCheckRollup: [] })]),
      stderr: '',
    });

    const result = expectOkResult(await fetchMyPRs(REPO));

    expect(result[0].checks).toEqual([]);
    expect(result[0].pull.checks).toBe('none');
  });

  it('extracts a job id from the check details url', async () => {
    const mock = await mockRunCapture();

    const pr = makePRJson({
      statusCheckRollup: [
        makeCheckRun('lint', 'SUCCESS', {
          detailsUrl: 'https://github.com/acme/app/actions/runs/123/job/456',
        }),
      ],
    });

    mock.mockResolvedValue({ exitCode: 0, stdout: JSON.stringify([pr]), stderr: '' });

    const result = expectOkResult(await fetchMyPRs(REPO));

    expect(result[0].checks[0]).toMatchObject({ runId: 123, jobId: 456 });
  });
});

describe('fetchReviewRequests', () => {
  it('returns parsed review PRs with full data', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({
      exitCode: 0,
      stdout: JSON.stringify([
        makePRJson({ number: 568, title: 'Fix filters', headRefName: 'hotfix/PROJ-4487' }),
      ]),
      stderr: '',
    });

    const result = expectOkResult(await fetchReviewRequests(REPO));

    expect(result).toHaveLength(1);
    expect(result[0].pull).toMatchObject({ number: 568, mergeable: 'mergeable' });
    expect(result[0].checks).toHaveLength(3);
  });

  it('returns error on failure', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 1, stdout: '', stderr: 'not found' });

    const result = await fetchReviewRequests(REPO);

    expect(result.ok).toBe(false);
  });

  it('returns error on invalid JSON', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 0, stdout: 'oops', stderr: '' });

    const result = await fetchReviewRequests(REPO);

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.error).toStartWith('Failed to parse review requests: ');
  });
});

describe('fetchPRDetail', () => {
  it('returns detail with all comments', async () => {
    const detail = await loadPrDetail({
      body: 'Fix the broken thing',
      comments: [
        {
          author: { login: 'github-actions' },
          body: 'JIRA link',
          createdAt: '2026-04-02T19:05:33Z',
        },
        {
          author: { login: 'nx-cloud' },
          body: 'NX Cloud report',
          createdAt: '2026-04-02T19:06:00Z',
        },
        { author: { login: 'doug' }, body: 'LGTM', createdAt: '2026-04-02T20:00:00Z' },
      ],
    });

    expect(detail.body).toBe('Fix the broken thing');
    expect(detail.comments).toHaveLength(3);
    expect(detail.comments.map((comment) => comment.author)).toEqual([
      'github-actions',
      'nx-cloud',
      'doug',
    ]);
  });

  it('exposes the base branch on the parsed PR', async () => {
    const detail = await loadPrDetail({ baseRefName: 'main' });

    expect(detail.pull.base).toBe('main');
  });

  it('passes PR number to gh CLI', async () => {
    const mock = await mockGhSuccess(makePRJson({ body: '', comments: [] }));

    await fetchPRDetail(567, REPO);

    expect(mock).toHaveBeenCalledWith('gh', expect.arrayContaining(['pr', 'view', '567']));
  });

  it('returns error on failure', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 1, stdout: '', stderr: 'not found' });

    const result = await fetchPRDetail(999, REPO);

    expect(result.ok).toBe(false);
  });

  it('returns error on invalid JSON', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 0, stdout: '{oops', stderr: '' });

    const result = await fetchPRDetail(567, REPO);

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.error).toStartWith('Failed to parse PR detail: ');
  });
});

describe('fetchAllRuns', () => {
  it('reads runs in the shape the app shows', async () => {
    const mock = await mockGhSuccess([
      {
        databaseId: 123,
        displayTitle: 'Fix the thing',
        workflowName: 'CI',
        status: 'completed',
        conclusion: 'failure',
        headBranch: 'main',
        event: 'push',
        url: 'https://github.com/acme/app/actions/runs/123',
        createdAt: '2026-04-02T19:05:33Z',
      },
    ]);

    expect(expectOkResult(await fetchAllRuns(REPO))).toEqual([
      {
        repository: REPO,
        id: 123,
        title: 'Fix the thing',
        workflow: 'CI',
        branch: 'main',
        event: 'push',
        state: 'failed',
        url: 'https://github.com/acme/app/actions/runs/123',
        createdAt: '2026-04-02T19:05:33Z',
      },
    ]);
    expect(mock).toHaveBeenCalledWith('gh', expect.arrayContaining(['run', 'list', REPO]));
  });

  it('skips a run without an id', async () => {
    await mockGhSuccess([{ displayTitle: 'No id', status: 'completed' }]);

    expect(expectOkResult(await fetchAllRuns(REPO))).toEqual([]);
  });

  it('fails when gh returns something other than a list', async () => {
    await mockGhSuccess({ message: 'Not Found' });

    const result = await fetchAllRuns(REPO);

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.error).toBe('Failed to parse workflow runs: gh returned JSON of the wrong shape');
  });
});

describe('fetchRunJobs', () => {
  it('returns parsed jobs with steps', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({
      exitCode: 0,
      stdout: JSON.stringify({
        jobs: [
          {
            name: 'lint',
            status: 'completed',
            conclusion: 'success',
            databaseId: 456,
            steps: [{ name: 'Run lint', status: 'completed', conclusion: 'success' }],
          },
        ],
      }),
      stderr: '',
    });

    const result = expectOkResult(await fetchRunJobs(123, REPO));

    expect(result).toEqual([
      { id: 456, name: 'lint', state: 'passed', steps: [{ name: 'Run lint', state: 'passed' }] },
    ]);
  });

  it('passes run ID to gh CLI', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 0, stdout: JSON.stringify({ jobs: [] }), stderr: '' });

    await fetchRunJobs(789, REPO);

    expect(mock).toHaveBeenCalledWith('gh', expect.arrayContaining(['run', 'view', '789']));
  });

  it('returns error on failure', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 1, stdout: '', stderr: 'no jobs' });

    const result = await fetchRunJobs(123, REPO);

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.error).toBe('no jobs');
  });

  it('returns error on invalid JSON', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 0, stdout: '{bad', stderr: '' });

    const result = await fetchRunJobs(123, REPO);

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.error).toStartWith('Failed to parse run jobs: ');
  });
});

describe('fetchJobLog', () => {
  it('returns log text on success', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 0, stdout: 'Step 1: success\nStep 2: done', stderr: '' });

    const result = expectOkResult(await fetchJobLog(456, REPO));

    expect(result).toContain('Step 1: success');
  });

  it('returns error on failure', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 1, stdout: '', stderr: 'not found' });

    const result = await fetchJobLog(999, REPO);

    expect(result.ok).toBe(false);
  });
});

describe('openPRInBrowser', () => {
  it('returns success', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 0, stdout: '', stderr: '' });

    const result = await openPRInBrowser(567, REPO);

    expect(result.ok).toBe(true);
  });

  it('passes PR number and --web flag', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 0, stdout: '', stderr: '' });

    await openPRInBrowser(567, REPO);

    expect(mock).toHaveBeenCalledWith('gh', expect.arrayContaining(['pr', 'view', '567', '--web']));
  });

  it('returns error on failure', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 1, stdout: '', stderr: '' });

    const result = await openPRInBrowser(567, REPO);

    expect(result.ok).toBe(false);
  });
});

describe('openRunInBrowser', () => {
  it('returns success', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 0, stdout: '', stderr: '' });

    const result = await openRunInBrowser('https://github.com/run/123');

    expect(result.ok).toBe(true);
  });

  it('returns error on failure', async () => {
    const mock = await mockRunCapture();

    mock.mockResolvedValue({ exitCode: 1, stdout: '', stderr: '' });

    const result = await openRunInBrowser('https://github.com/run/123');

    expect(result.ok).toBe(false);
  });
});

describe('openPRDiff', () => {
  const block = 'block:01a23886-a063-70de-8cbe-33dbf48b9c91';
  const created = { window_id: 'window:01a23886-a091-7afc-97ea-465b0a5c0c10', block_ids: [] };

  const fakeRex = (answer: { exitCode: number; stdout: string }) => {
    const calls: string[][] = [];

    const run = async (args: string[]) => {
      calls.push(args);

      return answer;
    };

    return { calls, run };
  };

  const sentLayout = (calls: string[][]) => {
    const [args] = calls;

    expect(args?.slice(0, 5)).toEqual(['api', 'call', '-s', block, 'session.new_window']);

    return JSON.parse(args?.[5] ?? '{}') as {
      window_label: string;
      focus: boolean;
      layout: { block: { options: { cwd: string; command: string[]; exit: unknown } } };
    };
  };

  const original = process.env.REX_BLOCK;

  beforeEach(() => {
    process.env.REX_BLOCK = block;
  });

  afterEach(() => {
    if (original === undefined) delete process.env.REX_BLOCK;
    else process.env.REX_BLOCK = original;
  });

  it('says so outside Rex and asks Rex for nothing', async () => {
    delete process.env.REX_BLOCK;

    const rex = fakeRex({ exitCode: 0, stdout: JSON.stringify(created) });
    const result = await openPRDiff(583, 'main', rex.run);

    expect(result).toEqual({
      ok: false,
      error: 'Not inside Rex. Run visor in a Rex terminal to open the PR diff.',
    });
    expect(rex.calls).toEqual([]);
  });

  it('opens a focused Rex tab in this session that fetches the PR and runs CodeDiff against its base', async () => {
    const rex = fakeRex({ exitCode: 0, stdout: JSON.stringify(created) });

    expect(await openPRDiff(583, 'release/2026.04', rex.run)).toEqual({
      ok: true,
      data: undefined,
    });

    const sent = sentLayout(rex.calls);

    expect(sent.window_label).toBe('pr-583-diff');
    expect(sent.focus).toBe(true);
    expect(sent.layout.block.options.cwd).toBe(process.cwd());
    expect(sent.layout.block.options.exit).toEqual({ on_completion: false });

    const [shell, flag, script] = sent.layout.block.options.command;

    expect([shell, flag]).toEqual(['sh', '-c']);
    expect(script).toContain('git fetch --no-tags origin pull/583/head');
    expect(script).toContain("git merge-base FETCH_HEAD 'origin/release/2026.04'");
    expect(script).toContain('nvim -c "CodeDiff $BASE...FETCH_HEAD"');
  });

  it('falls back to main when baseRefName is empty', async () => {
    const rex = fakeRex({ exitCode: 0, stdout: JSON.stringify(created) });

    await openPRDiff(42, '', rex.run);

    expect(sentLayout(rex.calls).layout.block.options.command[2]).toContain(
      "git merge-base FETCH_HEAD 'origin/main'",
    );
  });

  it('quotes branch names before interpolating them into the shell script', async () => {
    const rex = fakeRex({ exitCode: 0, stdout: JSON.stringify(created) });
    const branchName = "team's-branch";

    await openPRDiff(584, branchName, rex.run);

    const script = sentLayout(rex.calls).layout.block.options.command[2];

    expect(script).toContain(`git merge-base FETCH_HEAD ${singleQuote(`origin/${branchName}`)}`);
    expect(script).not.toContain("git merge-base FETCH_HEAD origin/team's-branch");
  });

  it.each([
    { exitCode: 1, stdout: '' },
    { exitCode: 0, stdout: 'not json' },
    { exitCode: 0, stdout: JSON.stringify({ block_ids: [] }) },
  ])('reports a failure when Rex answers %j', async (answer) => {
    const rex = fakeRex(answer);

    expect(await openPRDiff(583, 'main', rex.run)).toEqual({
      ok: false,
      error: 'Rex could not open the diff tab.',
    });
  });
});
