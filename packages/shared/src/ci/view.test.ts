import { describe, expect, it } from 'bun:test';

import * as z from 'zod/mini';

import { ExternalLinkSchema } from './external-links';
import {
  CI_LOG_MAX_BYTES,
  ciJobsViewSchema,
  ciLogViewSchema,
  ciViewSchema,
  ticketExternalLinksSchema,
} from './view';
import type { CiIdentity, CiJobsView, CiLogView, CiView } from './view';

const identity: CiIdentity = {
  ticketId: 'PROJ-1',
  scopeId: 'scope-1',
  attemptId: 'attempt-1',
  repo: 'example/fixture',
  pr: 42,
  head: 'a'.repeat(40),
  branch: 'PROJ-1-feature',
};

const time = '2026-10-16T12:00:00.000Z';
const available = (url: string) => ({ state: 'available' as const, url });
const unavailable = { state: 'unavailable' as const, reason: 'No verified external job.' };

const view: CiView = {
  identity,
  observedAt: time,
  state: 'ready',
  runs: [
    {
      id: 7,
      attempt: 1,
      name: 'CI',
      state: 'passed',
      finished: true,
      link: available('https://github.com/example/fixture/actions/runs/7'),
    },
  ],
  checks: [
    {
      context: 'External',
      state: 'MYSTERY',
      bucket: 'pending',
      link: unavailable,
      logs: 'unavailable',
    },
  ],
  runsTruncated: false,
  pullRequestLink: available('https://github.com/example/fixture/pull/42'),
  repositoryLink: available('https://github.com/example/fixture'),
};

const jobs: CiJobsView = {
  identity,
  observedAt: time,
  state: 'ready',
  runId: 7,
  attempt: 1,
  jobsTruncated: false,
  jobs: [
    {
      id: 9,
      name: 'Test',
      state: 'passed',
      finished: true,
      link: available('https://github.com/example/fixture/actions/runs/7/job/9'),
      steps: [{ number: 1, name: 'Test', state: 'passed' }],
      stepsTruncated: false,
    },
  ],
};

const log: CiLogView = {
  identity,
  observedAt: time,
  runId: 7,
  jobId: 9,
  attempt: 1,
  link: available('https://github.com/example/fixture/actions/runs/7/job/9'),
  state: 'available',
  text: 'plain\ttext\n',
  truncated: false,
};

const otherRunJob = 'https://github.com/example/fixture/actions/runs/8/job/9';

const linkedJobs = (url: string) => ({
  ...jobs,
  jobs: jobs.jobs.map((job) => ({ ...job, link: available(url) })),
});

const acceptsObservedViews = () => {
  expect(z.validate(ciViewSchema('PROJ-1'), view)).toBe(true);
  expect(z.validate(ciJobsViewSchema(identity, 7, 1), jobs)).toBe(true);
  expect(z.validate(ciLogViewSchema(identity, 7, 9, 1), log)).toBe(true);
  expect(
    z.validate(ciJobsViewSchema(identity, 7), {
      ...jobs,
      state: 'partial',
      jobs: jobs.jobs.map((job) => ({
        ...job,
        state: 'neutral',
        steps: null,
      })),
    }),
  ).toBe(true);
  expect(
    z.validate(ciLogViewSchema(identity, 7, 9, 1), {
      ...log,
      state: 'unavailable',
      text: undefined,
      reason: 'Unavailable',
    }),
  ).toBe(false);

  const { text: _text, truncated: _truncated, ...common } = log;

  expect(
    z.validate(ciLogViewSchema(identity, 7, 9, 1), {
      ...common,
      state: 'unavailable',
      reason: 'Unavailable',
    }),
  ).toBe(true);
};

const rejectsCoercedViews = () => {
  for (const state of [['ready'], { toString: () => 'ready' }, 0, null, 'green']) {
    expect(z.validate(ciViewSchema('PROJ-1'), { ...view, state })).toBe(false);
    expect(z.validate(ciJobsViewSchema(identity, 7), { ...jobs, state })).toBe(false);
  }

  for (const changes of [
    { token: 'must-not-cross' },
    { observedAt: '2026-02-31' },
    { observedAt: '' },
    { state: 'empty' },
    { runsTruncated: true },
    { runs: [...view.runs, ...view.runs] },
    { runs: [{ ...view.runs[0], state: 'green' }] },
    { runs: [{ ...view.runs[0], attempt: 0 }] },
  ]) {
    expect(z.validate(ciViewSchema('PROJ-1'), { ...view, ...changes })).toBe(false);
  }

  expect(
    z.validate(ciJobsViewSchema(identity, 7), { ...jobs, jobs: [...jobs.jobs, ...jobs.jobs] }),
  ).toBe(false);
};

const bindsIdentity = () => {
  expect(z.validate(ciViewSchema('PROJ-2'), view)).toBe(false);

  for (const changes of [
    { scopeId: 'new' },
    { attemptId: 'new' },
    { repo: 'other/repo' },
    { pr: 43 },
    { head: 'b'.repeat(40) },
    { branch: 'main' },
  ]) {
    expect(
      z.validate(ciJobsViewSchema(identity, 7), { ...jobs, identity: { ...identity, ...changes } }),
    ).toBe(false);
    expect(
      z.validate(ciLogViewSchema(identity, 7, 9, 1), {
        ...log,
        identity: { ...identity, ...changes },
      }),
    ).toBe(false);
  }

  expect(z.validate(ciJobsViewSchema(identity, 8), jobs)).toBe(false);
  expect(z.validate(ciJobsViewSchema(identity, 7, 2), jobs)).toBe(false);
  expect(z.validate(ciLogViewSchema(identity, 7, 8, 1), log)).toBe(false);
  expect(z.validate(ciLogViewSchema(identity, 7, 9, 2), log)).toBe(false);
  expect(z.validate(ciLogViewSchema(identity, 7, 9, 1), { ...log, runId: '7' })).toBe(false);
  expect(
    z.validate(ciViewSchema('PROJ-1'), { ...view, identity: { ...identity, repo: '../repo' } }),
  ).toBe(false);
};

const rejectsUnsafeUrls = () => {
  for (const url of [
    'http://github.com/example/fixture/pull/42',
    'https://user:secret@github.com/example/fixture/pull/42',
    'https://@github.com/example/fixture/pull/42',
    'https://github.com/example/fixture/pull/42?',
    'https://github.com/example/fixture/pull/42#',
    'https://github.com/example/fixture/foo/%2e%2e/pull/42',
    'javascript:alert(1)',
  ]) {
    expect(z.validate(ExternalLinkSchema, available(url))).toBe(false);
  }

  for (const url of [
    'https://github.com/other/repo/pull/42',
    'https://github.com/example/fixture/pull/43',
    'https://github.com.evil.test/example/fixture/pull/42',
  ]) {
    expect(z.validate(ciViewSchema('PROJ-1'), { ...view, pullRequestLink: available(url) })).toBe(
      false,
    );
  }

  expect(z.validate(ciJobsViewSchema(identity, 7), linkedJobs(otherRunJob))).toBe(false);
  expect(
    z.validate(ciLogViewSchema(identity, 7, 9, 1), {
      ...log,
      link: available('https://github.com/example/fixture/actions/runs/7/job/10'),
    }),
  ).toBe(false);
  expect(
    z.validate(ticketExternalLinksSchema('PROJ-1'), {
      ticketId: 'PROJ-1',
      identity,
      jira: available('https://jira.example.test/browse/PROJ-2'),
      github: view.pullRequestLink,
      repository: view.repositoryLink,
    }),
  ).toBe(false);
  expect(
    z.validate(ticketExternalLinksSchema('PROJ-1'), {
      ticketId: 'PROJ-1',
      identity: null,
      jira: unavailable,
      github: view.pullRequestLink,
      repository: unavailable,
    }),
  ).toBe(true);
};

const enforcesLimits = () => {
  for (const text of [
    'a'.repeat(CI_LOG_MAX_BYTES + 1),
    'é'.repeat(CI_LOG_MAX_BYTES / 2 + 1),
    '\u001b[31mred',
    'hello\u0000',
    '\u202ereverse',
    '\r',
  ]) {
    expect(z.validate(ciLogViewSchema(identity, 7, 9, 1), { ...log, text })).toBe(false);
  }

  expect(
    z.validate(ciLogViewSchema(identity, 7, 9, 1), {
      ...log,
      text: 'é'.repeat(CI_LOG_MAX_BYTES / 2),
      truncated: true,
    }),
  ).toBe(true);
  expect(
    z.validate(ciViewSchema('PROJ-1'), {
      ...view,
      runs: Array.from({ length: 101 }, (_, id) => ({ ...view.runs[0], id: id + 1 })),
    }),
  ).toBe(false);
  expect(
    z.validate(ciJobsViewSchema(identity, 7), {
      ...jobs,
      jobs: Array.from({ length: 51 }, () => jobs.jobs[0]),
    }),
  ).toBe(false);
  expect(
    z.validate(ciJobsViewSchema(identity, 7), {
      ...jobs,
      jobs: jobs.jobs.map((job) => ({
        ...job,
        steps: Array.from({ length: 101 }, (_, index) => ({
          number: index + 1,
          name: 'Step',
          state: 'running',
        })),
      })),
    }),
  ).toBe(false);
  expect(
    z.validate(ciJobsViewSchema(identity, 7), {
      ...jobs,
      jobs: jobs.jobs.map((job) => ({ ...job, steps: null })),
    }),
  ).toBe(false);
};

describe('closed contextual CI response boundaries', () => {
  it(
    'accepts complete observed DTOs, neutral states and explicitly partial or missing steps',
    acceptsObservedViews,
  );
  it(
    'rejects coerced states, unexpected properties, invalid timestamps, states and duplicate IDs',
    rejectsCoercedViews,
  );
  it(
    'binds ticket, scope revision, attempt, repo, PR, head, run and job without case or ID coercion',
    bindsIdentity,
  );
  it(
    'rejects unsafe and mismatched URL identities, including empty query/fragment and encoded traversal',
    rejectsUnsafeUrls,
  );
  it(
    'enforces server byte/cardinality limits and strips no malformed text silently',
    enforcesLimits,
  );
});

it('accepts the byte-order marks that start each step of a job log, but no other format characters', () => {
  const steps =
    'unit\tSet up job\t﻿2026-11-10T12:00:00.0000000Z Current runner version\n' +
    'unit\tSet up job\t2026-11-10T12:00:01.0000000Z Runner name\n' +
    'unit\tRun tests\t﻿2026-11-10T12:00:02.0000000Z ##[group]Run bun test\n';

  expect(z.validate(ciLogViewSchema(identity, 7, 9, 1), { ...log, text: steps })).toBe(true);

  for (const text of [`${steps}⁦isolate`, `${steps}​space`]) {
    expect(z.validate(ciLogViewSchema(identity, 7, 9, 1), { ...log, text })).toBe(false);
  }
});

it('accepts validated repository links before publication without authorizing CI links', () => {
  const links = {
    ticketId: 'PROJ-1',
    identity: null,
    jira: available('https://jira.example.test/browse/PROJ-1'),
    github: unavailable,
    repository: view.repositoryLink,
  };

  expect(z.validate(ticketExternalLinksSchema('PROJ-1'), links)).toBe(true);
  expect(
    z.validate(ticketExternalLinksSchema('PROJ-1'), { ...links, repository: unavailable }),
  ).toBe(true);
  expect(z.validate(ticketExternalLinksSchema('PROJ-2'), links)).toBe(false);
  expect(
    z.validate(ticketExternalLinksSchema('PROJ-1'), {
      ...links,
      identity: { ...identity, repo: 'other/repo' },
    }),
  ).toBe(false);
  expect(
    z.validate(ticketExternalLinksSchema('PROJ-1'), {
      ...links,
      jira: available('https://jira.example.test/browse/PROJ-2'),
    }),
  ).toBe(false);
  expect(z.validate(ticketExternalLinksSchema('PROJ-1'), { ...links, ci: [] })).toBe(false);
  expect(
    z.validate(ticketExternalLinksSchema('PROJ-1'), { ...links, ci: [view.runs[0]?.link] }),
  ).toBe(false);
  expect(
    z.validate(ticketExternalLinksSchema('PROJ-1'), {
      ...links,
      github: available('https://github.com/other/repo/pull/42'),
    }),
  ).toBe(false);

  for (const url of [
    'http://github.com/example/fixture',
    'https://github.com.evil.test/example/fixture',
    'https://user:secret@github.com/example/fixture',
    'https://github.com/example/fixture?',
    'https://github.com/example/fixture#',
    'https://github.com/example/%66ixture',
    'https://github.com/example/fixture/../other',
    'https://github.com/example/fixture/',
    'https://github.com/example/fixture/pull/42',
    'https://github.com/example',
    'https://github.com/-example/fixture',
  ]) {
    expect(
      z.validate(ticketExternalLinksSchema('PROJ-1'), { ...links, repository: available(url) }),
    ).toBe(false);
  }
});

it('validates persisted website links independently of executable CI identity', () => {
  const links = {
    ticketId: 'PROJ-1',
    identity: null,
    jira: available('https://jira.example.test/browse/PROJ-1'),
    github: view.pullRequestLink,
    repository: view.repositoryLink,
    ci: [available('https://github.com/example/fixture/actions/runs/7')],
  };

  expect(z.validate(ticketExternalLinksSchema('PROJ-1'), links)).toBe(true);

  for (const url of [
    'https://github.com/other/repo/actions/runs/7',
    'https://github.com/example/fixture/actions/runs/0',
    'https://github.com/example/fixture/actions/runs/9007199254740992',
    'https://github.com/example/fixture/actions/runs/7?token=secret',
    'https://evil.example.test/example/fixture/actions/runs/7',
  ]) {
    expect(
      z.validate(ticketExternalLinksSchema('PROJ-1'), { ...links, ci: [available(url)] }),
    ).toBe(false);
  }
});
