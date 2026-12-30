import { hoursAgo } from '../clock';
import { DEMO_REPO } from '../github';
import type { DemoJob } from '../github';
import { AUTHORED } from '../pulls/pulls';

export const RUNS = [
  {
    databaseId: 9001,
    displayTitle: 'Companion cube shows the wrong price at checkout',
    workflowName: 'CI',
    status: 'completed',
    conclusion: 'failure',
    headBranch: AUTHORED[1]?.headRefName,
    event: 'pull_request',
    url: `https://github.com/${DEMO_REPO}/actions/runs/9001`,
    createdAt: hoursAgo(1),
  },
  {
    databaseId: 9000,
    displayTitle: 'Show saved carts on the account page',
    workflowName: 'CI',
    status: 'completed',
    conclusion: 'success',
    headBranch: AUTHORED[0]?.headRefName,
    event: 'pull_request',
    url: `https://github.com/${DEMO_REPO}/actions/runs/9000`,
    createdAt: hoursAgo(4),
  },
  {
    databaseId: 8999,
    displayTitle: 'Move checkout copy into the CMS',
    workflowName: 'Preview',
    status: 'in_progress',
    conclusion: '',
    headBranch: AUTHORED[2]?.headRefName,
    event: 'push',
    url: `https://github.com/${DEMO_REPO}/actions/runs/8999`,
    createdAt: hoursAgo(0.2),
  },
];

export const DEMO_GITHUB_JOBS: Record<number, DemoJob> = {
  71: {
    name: 'verify',
    steps: [
      {
        name: 'Set up job',
        conclusion: 'success',
        lines: ['##[group]Run bun install', '412 packages installed', '##[endgroup]'],
      },
      { name: 'Install', conclusion: 'success', lines: [] },
      {
        name: 'Test',
        conclusion: 'failure',
        lines: [
          'bun test',
          'checkout/pay.test.ts:',
          '✗ charges once when Pay is pressed twice',
          '  Expected 1 charge, received 2',
          '##[error]Process completed with exit code 1.',
        ],
      },
    ],
  },
  72: {
    name: 'lint',
    steps: [{ name: 'Lint', conclusion: 'success', lines: ['$ oxlint', 'Found 0 warnings.'] }],
  },
};

const JOBS = Object.entries(DEMO_GITHUB_JOBS).map(([id, { name, steps }]) => ({
  databaseId: Number(id),
  name,
  status: 'completed',
  conclusion: steps.at(-1)?.conclusion,
  url: `https://github.com/${DEMO_REPO}/actions/runs/9001/job/${id}`,
  steps: steps.map((step) => ({
    name: step.name,
    status: 'completed',
    conclusion: step.conclusion,
  })),
}));

export const runDetail = (runs: typeof RUNS, id: number) => {
  const run = runs.find((item) => item.databaseId === id) ?? runs[0];

  return { ...run, jobs: JOBS };
};
