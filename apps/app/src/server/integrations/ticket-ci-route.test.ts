import { afterEach, expect, it } from 'bun:test';

import { configure, getConfig } from '@logtape/logtape';
import type { LogRecord } from '@logtape/logtape';
import type { CiIdentity, CiJobsView, CiLogView, CiView } from '@visor/shared/ci/view';
import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import { mountRoutes } from '~/lib/http/routes.fixture';

import type { createCiViewService } from './ci-view';
import { CiViewError } from './ci-view';
import { createTicketCiRoutes } from './ticket-ci-route';

const identity: CiIdentity = {
  ticketId: 'PROJ-1',
  scopeId: 'scope-1',
  attemptId: 'attempt-1',
  repo: 'example/fixture',
  pr: 42,
  head: 'a'.repeat(40),
  branch: 'PROJ-1-feature',
};

const unavailable = { state: 'unavailable' as const, reason: 'No source metadata.' };

const fixtureViews = (): { view: CiView; jobs: CiJobsView; log: CiLogView } => {
  const view: CiView = {
    identity,
    observedAt: new Date().toISOString(),
    state: 'empty',
    runs: [],
    checks: [],
    runsTruncated: false,
    pullRequestLink: unavailable,
    repositoryLink: unavailable,
  };

  const jobs: CiJobsView = {
    identity,
    observedAt: view.observedAt,
    runId: 7,
    attempt: 1,
    state: 'empty',
    jobs: [],
    jobsTruncated: false,
  };

  const log: CiLogView = {
    identity,
    observedAt: view.observedAt,
    runId: 7,
    jobId: 9,
    attempt: 1,
    link: unavailable,
    state: 'unavailable',
    reason: 'Not reported.',
  };

  return { view, jobs, log };
};

const fixtureReaders = (
  observed: (args: unknown[]) => void,
  { view, jobs, log }: ReturnType<typeof fixtureViews>,
) => ({
  links: async (key: string) => {
    observed(['links', key]);

    return {
      ticketId: key,
      identity: null,
      jira: unavailable,
      github: unavailable,
      repository: unavailable,
    };
  },
  ci: {
    view: async (key: string, _context: unknown, pull?: string, refresh = false) => {
      observed(['view', key, ...(pull ? [pull] : []), ...(refresh ? [{ refresh }] : [])]);

      return view;
    },
    jobs: async (key: string, run: number, _context: unknown, pull?: string, refresh = false) => {
      observed(['jobs', key, run, ...(pull ? [pull] : []), ...(refresh ? [{ refresh }] : [])]);

      return jobs;
    },
    log: async (...args: Parameters<ReturnType<typeof createCiViewService>['log']>) => {
      observed(['log', args[0], args[1], args[2], args[4]]);

      return log;
    },
    close: async () => {},
  },
});

const fixture = (views = fixtureViews()) => {
  const calls: unknown[][] = [];

  const state = { authorized: true, revokeAfterRead: false, fail: undefined as Error | undefined };

  const observed = (args: unknown[]) => {
    calls.push(args);

    if (state.revokeAfterRead) state.authorized = false;

    if (state.fail) throw state.fail;
  };

  const readers = fixtureReaders(observed, views);

  const api = mountRoutes(
    '/api',
    new Hono<ApiEnv>()
      .use(async (c, next) => {
        c.set('authorized', async () => state.authorized);
        await next();
      })
      .route('/', createTicketCiRoutes(readers)),
  );

  const read = async (action: string, query = '', signal?: AbortSignal) => {
    const response = await api.request(`/api/tickets/PROJ-1/${action}${query}`, { signal });

    return { status: response.status, body: await response.json().catch(() => null) };
  };

  return { state, readers, read, calls };
};

it('dispatches only explicit bound read routes and rejects arbitrary selectors, pagination and log limits', async () => {
  const f = fixture();

  expect((await f.read('links')).status).toBe(200);
  expect((await f.read('ci')).status).toBe(200);
  expect((await f.read('ci/runs/7/jobs')).status).toBe(200);
  expect((await f.read('ci/runs/7/jobs/9/log', '?refresh=1')).status).toBe(200);
  expect(f.calls).toEqual([
    ['links', 'PROJ-1'],
    ['view', 'PROJ-1'],
    ['jobs', 'PROJ-1', 7],
    ['log', 'PROJ-1', 7, 9, { refresh: true }],
  ]);

  const count = f.calls.length;

  for (const id of ['0', '-1', '1.2', '01', '1e2', '9007199254740992', '--web', 'NaN']) {
    expect((await f.read(`ci/runs/${id}/jobs`)).status).toBe(400);
  }

  for (const query of [
    '?repo=other/repo',
    '?limit=999999',
    '?refresh=0',
    '?refresh=1&refresh=1',
    '?refresh=1&command=whoami',
    '?cursor=1',
    '?section=step-1',
  ]) {
    expect((await f.read('ci/runs/7/jobs/9/log', query)).status).toBe(400);
  }

  expect((await f.read('links', '?refresh=1')).status).toBe(400);
  expect(f.calls.length).toBe(count);
});

it('passes explicit refreshes to the bound view and jobs readers after a re-run', async () => {
  const f = fixture();

  expect((await f.read('ci', '?refresh=1')).status).toBe(200);
  expect((await f.read('ci/runs/7/jobs', '?refresh=1')).status).toBe(200);
  expect(f.calls).toEqual([
    ['view', 'PROJ-1', { refresh: true }],
    ['jobs', 'PROJ-1', 7, { refresh: true }],
  ]);
});

it('reads checks for one of the conversation’s pull requests only when named by its URL', async () => {
  const f = fixture();
  const pull = 'https://github.com/example/functions/pull/3';
  const named = `?pull=${encodeURIComponent(pull)}`;

  expect((await f.read('ci', named)).status).toBe(200);
  expect((await f.read('ci/runs/7/jobs', named)).status).toBe(200);
  expect((await f.read('ci/runs/7/jobs/9/log', `${named}&refresh=1`)).status).toBe(200);
  expect(f.calls).toEqual([
    ['view', 'PROJ-1', pull],
    ['jobs', 'PROJ-1', 7, pull],
    ['log', 'PROJ-1', 7, 9, { refresh: true, pull }],
  ]);

  for (const [action, query] of [
    ['links', named],
    ['ci', '?pull=https%3A%2F%2Fevil.example.com%2Fpull%2F3'],
    ['ci', '?pull=https%3A%2F%2Fgithub.com%2Fexample%2Fsite'],
    ['ci', `${named}&${named.slice(1)}`],
  ] as const) {
    expect((await f.read(action, query)).status).toBe(400);
  }

  expect(f.calls).toHaveLength(3);
});

it('checks sessions before and after reads, never returns already-read data after revocation', async () => {
  const f = fixture();

  f.state.authorized = false;
  expect((await f.read('ci')).status).toBe(401);
  expect(f.calls).toEqual([]);
  f.state.authorized = true;
  f.state.revokeAfterRead = true;
  expect(await f.read('ci')).toEqual({
    status: 401,
    body: { error: 'Sign in to read this ticket.' },
  });
  expect(f.calls.length).toBe(1);
});

it('keeps stale, unavailable, abort and sanitized failure outcomes separate', async () => {
  const f = fixture();

  f.state.fail = new CiViewError('stale', 'Fresh binding required.');
  expect((await f.read('ci')).status).toBe(409);
  f.state.fail = new Error('private fixture diagnostic must not escape');
  expect(await f.read('ci')).toEqual({
    status: 503,
    body: { error: 'Ticket CI observation is unavailable.' },
  });

  const cancelled = new AbortController();

  cancelled.abort();

  const count = f.calls.length;

  expect((await f.read('ci', '', cancelled.signal)).status).toBe(499);
  expect(f.calls.length).toBe(count);
});

const restoreLogging: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const restore of restoreLogging.splice(0)) await restore();
});

const captureWarnings = async () => {
  const logging = getConfig();
  const records: LogRecord[] = [];

  await configure({
    sinks: { capture: (record) => void records.push(record) },
    loggers: [
      {
        category: ['visor', 'integrations', 'ticket-ci'],
        sinks: ['capture'],
        lowestLevel: 'warning',
      },
      { category: ['logtape', 'meta'], lowestLevel: 'warning' },
    ],
    reset: true,
  });
  restoreLogging.push(async () => {
    if (logging) await configure({ ...logging, reset: true });
  });

  return records;
};

it('logs routine CI unavailability as a warning and GitHub data of the wrong shape as an error', async () => {
  const f = fixture();
  const records = await captureWarnings();

  f.state.fail = new CiViewError('unavailable', 'CI metadata is incomplete or invalid.', {
    cause: new Error('gh pr checks exited 1.'),
  });
  expect((await f.read('ci')).status).toBe(503);
  f.state.fail = new CiViewError('unavailable', 'CI metadata is incomplete or invalid.', {
    cause: new Error('GitHub returned metadata of the wrong shape at 0.name (custom).'),
    unexpected: true,
  });
  expect((await f.read('ci')).status).toBe(503);
  expect(records.map((record) => record.level)).toEqual(['warning', 'error']);
});

it('logs which read and fields fail the wire schema, never the log itself', async () => {
  const views = fixtureViews();

  const f = fixture({
    ...views,
    log: {
      identity,
      observedAt: views.view.observedAt,
      runId: 7,
      jobId: 9,
      attempt: 1,
      link: unavailable,
      state: 'available',
      text: 'private log line\u202e',
      truncated: false,
    },
  });

  const records = await captureWarnings();

  expect((await f.read('ci/runs/7/jobs')).status).toBe(200);
  expect(records).toEqual([]);
  expect((await f.read('ci/runs/7/jobs/9/log')).status).toBe(200);
  expect(records.map((record) => record.properties)).toEqual([
    { read: 'log', issues: [{ path: 'text', code: 'custom' }] },
  ]);
  expect(JSON.stringify(records[0]?.properties)).not.toContain('private log line');
});
