import type { DemoJob } from './github';

const step = (number: number, name: string, conclusion = 'success') => ({
  number,
  name,
  status: 'completed',
  conclusion,
});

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
        step(3, 'Run e2e tests', 'failure'),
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
