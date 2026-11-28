import type { CommandRunner } from '~/server/github/commands';

import type { DemoJob } from './github';

const REPO = 'aperture/test-chambers';
const SITE = `https://github.com/${REPO}`;

const step = (number: number, name: string, conclusion = 'success') => ({
  number,
  name,
  status: 'completed',
  conclusion,
});

const RUNS = [
  { databaseId: 101, name: 'CI', status: 'completed', conclusion: 'success' },
  { databaseId: 102, name: 'End-to-end', status: 'completed', conclusion: 'failure' },
];

type Step = ReturnType<typeof step>;

const JOBS: Record<number, { id: number; name: string; conclusion: string; steps: Step[] }[]> = {
  101: [
    {
      id: 1011,
      name: 'lint',
      conclusion: 'success',
      steps: [step(1, 'Set up job'), step(2, 'Install'), step(3, 'Lint')],
    },
    {
      id: 1012,
      name: 'unit tests',
      conclusion: 'success',
      steps: [step(1, 'Set up job'), step(2, 'Install'), step(3, 'Test')],
    },
  ],
  102: [
    {
      id: 1021,
      name: 'playwright',
      conclusion: 'failure',
      steps: [
        step(1, 'Set up job'),
        step(2, 'Install browsers'),
        step(3, 'Run end-to-end tests', 'failure'),
      ],
    },
  ],
};

const LOGS: Record<number, string> = {
  1011: [
    '2026-10-19T22:01:02Z ##[group]Run bun run lint',
    '2026-10-19T22:01:02Z $ oxlint --deny-warnings',
    '2026-10-19T22:01:04Z \u001b[32mFound 0 warnings and 0 errors.\u001b[0m',
    '2026-10-19T22:01:04Z ##[endgroup]',
  ].join('\n'),
  1012: [
    '2026-10-19T22:01:03Z ##[group]Run bun test',
    '2026-10-19T22:01:03Z bun test v1.4.4',
    '2026-10-19T22:01:05Z src/banner.test.ts:',
    '2026-10-19T22:01:05Z \u001b[32m✓\u001b[0m banner greets the visitor [0.41ms]',
    '2026-10-19T22:01:05Z \u001b[32m✓\u001b[0m banner is announced politely [0.12ms]',
    '2026-10-19T22:01:05Z',
    '2026-10-19T22:01:05Z  \u001b[32m2 pass\u001b[0m',
    '2026-10-19T22:01:05Z  0 fail',
    '2026-10-19T22:01:05Z ##[endgroup]',
  ].join('\n'),
  1021: [
    '2026-10-19T22:02:10Z ##[group]Run bunx playwright test',
    '2026-10-19T22:02:11Z Running 3 tests using 2 workers',
    '2026-10-19T22:02:14Z \u001b[32m  ✓\u001b[0m  home.spec.ts:4:1 › shows the welcome heading (812ms)',
    '2026-10-19T22:02:15Z \u001b[32m  ✓\u001b[0m  home.spec.ts:9:1 › shows the greeting banner (640ms)',
    '2026-10-19T22:02:19Z \u001b[31m  ✘\u001b[0m  login.spec.ts:6:1 › sign-in button says Sign in (4.1s)',
    '2026-10-19T22:02:19Z',
    '2026-10-19T22:02:19Z   1) login.spec.ts:6:1 › sign-in button says Sign in',
    '2026-10-19T22:02:19Z',
    '2026-10-19T22:02:19Z     \u001b[31mError: expect(locator).toHaveText(expected)\u001b[0m',
    '2026-10-19T22:02:19Z',
    "2026-10-19T22:02:19Z     Locator: getByRole('button', { name: /sign in/i })",
    '2026-10-19T22:02:19Z     Expected string: \u001b[32m"Sign in"\u001b[0m',
    '2026-10-19T22:02:19Z     Received string: \u001b[31m"Log on"\u001b[0m',
    '2026-10-19T22:02:19Z',
    '2026-10-19T22:02:20Z   \u001b[31m1 failed\u001b[0m',
    '2026-10-19T22:02:20Z   \u001b[32m2 passed\u001b[0m (9.8s)',
    '2026-10-19T22:02:20Z ##[error]Process completed with exit code 1.',
    '2026-10-19T22:02:20Z ##[endgroup]',
  ].join('\n'),
};

const CHECKS = [
  { name: 'lint', workflow: 'CI', bucket: 'pass', state: 'SUCCESS' },
  { name: 'unit tests', workflow: 'CI', bucket: 'pass', state: 'SUCCESS' },
  { name: 'playwright', workflow: 'End-to-end', bucket: 'fail', state: 'FAILURE' },
];

const git = async (cwd: string | undefined, args: string[]) => {
  // Bun.spawn otherwise passes the environment Bun started with, not the demo's HOME and Git setup.
  const child = Bun.spawn(['git', ...args], {
    cwd,
    env: process.env,
    stdout: 'pipe',
    stderr: 'ignore',
  });

  const output = await new Response(child.stdout).text();

  return { output, exitCode: await child.exited };
};

type Send = (value: unknown) => void;

const runDemoGit = async (argv: readonly string[], cwd: string | undefined, send: Send) => {
  if (argv.includes('get-url')) {
    send(`${SITE}.git\n`);

    return 0;
  }

  const result = await git(cwd, argv.slice(1));

  send(result.output);

  return result.exitCode;
};

const pullRequestView = (pr: number, head: string, branch: string) => ({
  number: pr,
  url: `${SITE}/pull/${pr}`,
  headRefOid: head,
  headRefName: branch,
  baseRefName: 'main',
  baseRefOid: head,
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'BLOCKED',
  isDraft: false,
  reviewDecision: 'REVIEW_REQUIRED',
  state: 'OPEN',
  isCrossRepository: false,
});

const runJobs = (path: string, head: string) => {
  const id = Number(path.split('/')[5]);

  const jobs = (JOBS[id] ?? []).map((job) => ({
    ...job,
    run_id: id,
    run_attempt: 1,
    head_sha: head,
    html_url: `${SITE}/actions/runs/${id}/job/${job.id}`,
    status: 'completed',
  }));

  return { jobs, total_count: jobs.length };
};

const answerGh = (argv: readonly string[], head: string, branch: string, send: Send) => {
  const [, command, subcommand] = argv;
  const path = argv.find((arg) => arg.startsWith('repos/')) ?? '';

  // The selector is a PR number or URL; answer for whichever pull request was asked about.
  const pr = Number(/(\d+)$/.exec(argv[3] ?? '')?.[1]) || 132;

  if (command === 'pr' && subcommand === 'view') send(pullRequestView(pr, head, branch));
  else if (command === 'pr' && subcommand === 'checks') send(CHECKS);
  else if (command === 'run' && subcommand === 'list')
    send(
      RUNS.map((item) => ({
        ...item,
        headSha: head,
        url: `${SITE}/actions/runs/${item.databaseId}`,
        attempt: 1,
      })),
    );
  else if (command === 'run' && subcommand === 'view') {
    const id = Number(argv[3]);

    send({
      databaseId: id,
      headSha: head,
      headBranch: branch,
      url: `${SITE}/actions/runs/${id}`,
      attempt: 1,
    });
  } else if (command === 'api' && /\/runs\/\d+\/attempts\/\d+\/jobs/.test(path))
    send(runJobs(path, head));
  else throw new Error(`The demo has no fixture for gh ${command} ${subcommand}.`);
};

// A fake GitHub for the demo: real git in the demo worktree, fixture answers for every gh call.
export const demoCiRunner: CommandRunner = async (_env, argv, options, context) => {
  const send = (value: unknown) =>
    options.onOutput?.(typeof value === 'string' ? value : JSON.stringify(value), context, {
      stream: 'stdout',
    });

  if (argv[0] === 'git')
    return { ok: true, value: { exitCode: await runDemoGit(argv, options.cwd, send) } };

  if (argv[0] !== 'gh') throw new Error('The demo never runs other clients.');

  const head = (await git(options.cwd, ['rev-parse', 'HEAD'])).output.trim();
  const branch = (await git(options.cwd, ['branch', '--show-current'])).output.trim();

  answerGh(argv, head, branch, send);

  return { ok: true, value: { exitCode: 0 } };
};

// Each job's log belongs to its last step, the one that runs the command.
export const DEMO_CI_JOBS: Record<number, DemoJob> = Object.fromEntries(
  Object.values(JOBS)
    .flat()
    .map((job) => [
      job.id,
      {
        name: job.name,
        steps: job.steps.map((item, index) => ({
          name: item.name,
          conclusion: item.conclusion,
          lines:
            index === job.steps.length - 1
              ? (LOGS[job.id] ?? '').split('\n').map((line) => line.replace(/^\S+ ?/, ''))
              : [],
        })),
      },
    ]),
);
