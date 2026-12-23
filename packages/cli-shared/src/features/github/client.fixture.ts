import type { GithubPull, GithubRun } from '@visor/shared/github/github';
import { withStage, withStanding } from '@visor/shared/github/github-stage';

import type { BranchPull, GithubPullChecks } from './api';
import type { GithubClient } from './client';

const offline = async () => ({ ok: false as const, error: 'This fixture has no GitHub.' });

export const noGithub: GithubClient = {
  repository: offline,
  repositories: offline,
  mine: offline,
  reviews: offline,
  runs: offline,
  branchPulls: offline,
  pull: offline,
  diff: offline,
  jobs: offline,
  log: offline,
  approve: offline,
  mergeMethod: offline,
  merge: offline,
  openDiff: offline,
};

const REPO = 'aperture/portals';

const GITHUB_URL = `https://github.com/${REPO}`;

export const pullFixture = (
  number: number,
  title: string,
  changes: Partial<GithubPull> = {},
): GithubPullChecks => ({
  pull: withStanding(
    withStage({
      repository: REPO,
      number,
      title,
      url: `${GITHUB_URL}/pull/${number}`,
      author: 'chell',
      draft: false,
      state: 'open',
      branch: `change-${number}`,
      head: `head-of-${number}`,
      base: 'main',
      additions: 4,
      deletions: 2,
      review: 'none',
      mergeable: 'mergeable',
      checks: 'passed',
      labels: [],
      updatedAt: '2026-01-05T10:00:00Z',
      ...changes,
    }),
  ),
  checks: [
    {
      name: 'Unit tests',
      workflow: 'CI',
      state: changes.checks ?? 'passed',
      jobId: number * 10,
    },
  ],
  changedFiles: 1,
});

export const runFixture = (id: number, workflow: string): GithubRun => ({
  id,
  repository: REPO,
  title: 'Keep the login path',
  workflow,
  state: 'failed',
  branch: 'login',
  event: 'push',
  url: `${GITHUB_URL}/actions/runs/${id}`,
  createdAt: '2026-01-05T10:00:00Z',
});

const ok = <T>(data: T) => ({ ok: true as const, data });

type GithubAnswers = {
  mine?: GithubPullChecks[];
  reviews?: GithubPullChecks[];
  runs?: GithubRun[];
  branchPulls?: Record<string, BranchPull>;
  diff?: string;
  log?: string;
};

export const githubFixture = ({ mine = [], reviews = [], runs = [], ...rest }: GithubAnswers) => {
  const approved: number[] = [];
  const merged: { number: number; method: string; head: string }[] = [];

  const github: GithubClient = {
    ...noGithub,
    repository: async () => ok(REPO),
    mine: async () => ok(mine),
    reviews: async () => ok(reviews),
    runs: async () => ok(runs),
    branchPulls: async () => ok(rest.branchPulls ?? {}),
    pull: async (number) => {
      const found = [...mine, ...reviews].find(({ pull }) => pull.number === number);

      return found
        ? ok({ ...found, body: `What ${number} does.`, comments: [] })
        : { ok: false, error: `No pull request ${number}.` };
    },
    diff: async () => ok(rest.diff ?? ''),
    log: async () => ok(rest.log ?? ''),
    jobs: async () => ok([]),
    approve: async (number) => {
      approved.push(number);

      return ok(undefined);
    },
    mergeMethod: async () => ok('SQUASH'),
    merge: async (number, _repo, { method, head }) => {
      merged.push({ number, method, head });

      return ok(undefined);
    },
  };

  return { github, approved, merged };
};
