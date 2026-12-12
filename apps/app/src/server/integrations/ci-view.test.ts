import { afterEach, expect, it, mock, spyOn, vi } from 'bun:test';

import { BACKGROUND_CONTEXT, withAbortSignal } from '@earendil-works/chord/context';
import { CI_LOG_MAX_BYTES, ciLogViewSchema } from '@visor/shared/ci/view';
import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import { mountRoutes } from '~/lib/http/routes.fixture';
import { cleanJobLog } from '~/server/github/commands';

import { createCiViewService } from './ci-view';
import type { CiScope } from './ci-view';
import { openCiViewFixture } from './ci-view.fixture';
import { createTicketCiRoutes } from './ticket-ci-route';

const context = BACKGROUND_CONTEXT;
const OTHER_HEAD = 'b'.repeat(40);
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  vi.useRealTimers();
  mock.restore();

  for (const close of cleanups.splice(0).reverse()) await close();
});

const fixture = async (...args: Parameters<typeof openCiViewFixture>) => {
  const opened = await openCiViewFixture(...args);

  cleanups.push(opened.close);

  return opened;
};

const expectCachedViews = async (f: Awaited<ReturnType<typeof fixture>>) => {
  const views = await Promise.all(
    Array.from({ length: 10 }, () => f.service.view('ticket-1', context)),
  );

  expect(views[0]?.runs[0]).toMatchObject({
    id: 7,
    state: 'passed',
    finished: true,
    link: { state: 'available' },
  });
  expect(views[0]?.pullRequestLink).toEqual({
    state: 'available',
    url: 'https://github.com/example/fixture/pull/42',
  });
  expect(views[0]).not.toHaveProperty('status');
  expect(f.state.logReads).toBe(0);
  expect(f.state.jobReads).toBe(0);

  const children = f.commands.length;

  await f.service.view('ticket-1', context);
  expect(f.commands.length).toBe(children);
};

it('observes runs, then lazily jobs/steps and logs; repeated SSE reads use caches', async () => {
  const f = await fixture();

  await expectCachedViews(f);

  const jobViews = await Promise.all(
    Array.from({ length: 10 }, () => f.service.jobs('ticket-1', 7, context)),
  );

  expect(jobViews[0]).toMatchObject({
    state: 'ready',
    attempt: 1,
    jobs: [{ id: 9, steps: [{ number: 1, name: 'Test' }] }],
  });
  expect(f.state.jobReads).toBe(1);
  expect(f.state.logReads).toBe(0);

  const logs = await Promise.all(
    Array.from({ length: 10 }, () => f.service.log('ticket-1', 7, 9, context)),
  );

  expect(logs[0]).toMatchObject({
    state: 'available',
    text: 'fixture output\n',
    truncated: false,
    attempt: 1,
    runId: 7,
    jobId: 9,
  });
  expect(f.state.logReads).toBe(1);
  await f.service.log('ticket-1', 7, 9, context);
  expect(f.state.logReads).toBe(1);
  await Promise.all(
    Array.from({ length: 5 }, () => f.service.log('ticket-1', 7, 9, context, { refresh: true })),
  );
  expect(f.state.logReads).toBe(2);

  expect(f.logs[0]).toEqual({ repository: 'example/fixture', job: 9 });
  expect(f.commands.every((item) => item.timeout && item.timeout <= 30)).toBe(true);
  expect(
    f.commands.some((item) => item.argv.includes('--paginate') || item.argv.includes('--web')),
  ).toBe(false);

  const gh = f.commands.filter((item) => item.argv[0] === 'gh');

  expect(gh.map((item) => item.argv.slice(1, 3).join(' '))).toEqual(
    expect.arrayContaining(['pr view', 'pr checks', 'run list', 'run view', 'api --hostname']),
  );

  for (const item of gh) {
    expect(item.env).toMatchObject({ GH_PROMPT_DISABLED: '1', GH_PAGER: '', PAGER: '' });
  }
});

it('shows checks, workflows and runs whose names use emoji joiners or soft hyphens', async () => {
  const f = await fixture();
  const lint = '🧑\u200d💻 Lint';
  const workflow = 'Build\u00ad and test';

  f.state.checks = [{ name: lint, workflow, bucket: 'pass', state: 'SUCCESS' }];
  f.state.runList = f.state.runList.map((run) => ({ ...run, name: workflow }));

  const view = await f.service.view('ticket-1', context);

  expect(view.checks.map((check) => check.context)).toEqual([`${workflow}/${lint}`]);
  expect(view.runs.map((run) => run.name)).toEqual([workflow]);

  f.state.jobs = f.state.jobs.map((job) => ({ ...job, name: lint }));
  expect((await f.service.jobs('ticket-1', 7, context, undefined, true)).jobs[0]?.name).toBe(lint);
});

it('a pull request with no checks yet reads as empty, not as broken metadata', async () => {
  const f = await fixture();

  f.state.checks = undefined;
  f.state.runList = [];

  expect(await f.service.view('ticket-1', context)).toMatchObject({
    state: 'empty',
    checks: [],
    runs: [],
  });
});

it('a checks read that gh fails with no output stays a routine failure that never repeats gh', async () => {
  const f = await fixture();
  const said = 'HTTP 502: Bad Gateway (https://api.github.com/repos/example/fixture/pulls/42)';

  f.state.checks = undefined;
  f.state.checksStderr = said;

  const error = await f.service.view('ticket-1', context).catch((error: unknown) => error);

  expect(error).toMatchObject({ code: 'unavailable', unexpected: false });
  expect(Bun.inspect(error)).not.toContain('Bad Gateway');
});

it('refuses a check name that a bidirectional override would make read as something else', async () => {
  const f = await fixture();

  f.state.checks = [{ name: 'Lint‮', workflow: 'Build', bucket: 'pass', state: 'SUCCESS' }];

  await expect(f.service.view('ticket-1', context)).rejects.toMatchObject({ unexpected: true });
});

it('explicit refreshes bypass cached finished views and jobs after an owner re-run', async () => {
  const f = await fixture();
  const before = await f.service.view('ticket-1', context);
  const jobs = await f.service.jobs('ticket-1', 7, context);

  f.state.runList[0] = { ...f.state.runList[0], status: 'in_progress', conclusion: null };
  f.state.jobs = f.state.jobs.map((job) => ({ ...job, name: 'Re-run job' }));
  expect((await f.service.view('ticket-1', context)).runs).toEqual(before.runs);
  expect((await f.service.jobs('ticket-1', 7, context)).jobs).toEqual(jobs.jobs);
  expect((await f.service.view('ticket-1', context, undefined, true)).runs[0]?.state).toBe(
    'running',
  );
  expect((await f.service.jobs('ticket-1', 7, context, undefined, true)).jobs[0]?.name).toBe(
    'Re-run job',
  );
});

it('leaves out a cancelled copy of a workflow that a newer run on the same head replaced', async () => {
  const f = await fixture();
  const run = { ...f.state.runList[0], workflowDatabaseId: 100 };
  const url = (id: number) => `https://github.com/example/fixture/actions/runs/${id}`;
  const link = (id: number) => `${url(id)}/job/${id + 10}`;

  f.state.runList = [
    { ...run, databaseId: 6, url: url(6), conclusion: 'cancelled' },
    run,
    { ...run, databaseId: 5, url: url(5), workflowDatabaseId: 200, conclusion: 'cancelled' },
    {
      ...run,
      databaseId: 4,
      name: 'Lint',
      url: url(4),
      workflowDatabaseId: 300,
      conclusion: 'cancelled',
    },
  ];
  f.state.checks = [
    { name: 'unit', workflow: 'CI', bucket: 'cancel', state: 'CANCELLED', link: link(6) },
    { name: 'unit', workflow: 'CI', bucket: 'pass', state: 'SUCCESS', link: link(7) },
    { name: 'lint', workflow: 'Lint', bucket: 'cancel', state: 'CANCELLED', link: link(4) },
  ];

  const view = await f.service.view('ticket-1', context);

  expect(view.runs.map((item) => [item.id, item.state])).toEqual([
    [4, 'neutral'],
    [5, 'neutral'],
    [7, 'passed'],
  ]);
  expect(view.checks.map((check) => [check.context, check.bucket])).toEqual([
    ['CI/unit', 'pass'],
    ['Lint/lint', 'cancel'],
  ]);
});

it('does not invent successful status or log availability for queued/external/empty data', async () => {
  const f = await fixture();

  f.state.runList[0] = { ...f.state.runList[0], status: 'queued', conclusion: '' };
  f.job.status = 'queued';
  f.job.conclusion = null;
  delete f.job.steps;
  f.state.checks = [
    { name: 'External scanner', workflow: '', bucket: 'pending', state: 'MYSTERY' },
  ];

  const view = await f.service.view('ticket-1', context);

  expect(view.runs[0]).toMatchObject({ state: 'running', finished: false });
  expect(view.checks[0]).toMatchObject({ logs: 'unavailable', link: { state: 'unavailable' } });
  expect((await f.service.log('ticket-1', 7, 9, context)).state).toBe('unavailable');
  expect(f.state.logReads).toBe(0);
  expect((await f.service.jobs('ticket-1', 7, context)).jobs[0]?.steps).toBeNull();

  const empty = await fixture();

  empty.state.runList = [];
  empty.state.checks = [];
  expect((await empty.service.view('ticket-1', context)).state).toBe('empty');
  await expect(empty.service.jobs('ticket-1', 7, context)).rejects.toMatchObject({
    code: 'stale',
  });

  const unknown = await fixture();

  unknown.state.runList[0] = {
    ...unknown.state.runList[0],
    status: 'future-status',
    conclusion: 'future-conclusion',
  };
  expect((await unknown.service.view('ticket-1', context)).runs[0]).toMatchObject({
    state: 'running',
    finished: false,
  });
});

it('reports bounded partial jobs/steps instead of treating missing pages as zero', async () => {
  const f = await fixture();

  f.state.totalJobs = 200;
  f.job.steps = Array.from({ length: 101 }, (_, index) => ({
    number: index + 1,
    name: `Step ${index + 1}`,
    status: 'completed',
    conclusion: 'success',
  }));

  const result = await f.service.jobs('ticket-1', 7, context);

  expect(result.state).toBe('partial');
  expect(result.jobsTruncated).toBe(true);
  expect(result.jobs[0]?.steps?.length).toBe(100);
  expect(result.jobs[0]?.stepsTruncated).toBe(true);
  expect(f.state.jobReads).toBe(1);

  const empty = await fixture();

  empty.state.jobs = [];
  empty.state.totalJobs = 0;
  expect((await empty.service.jobs('ticket-1', 7, context)).state).toBe('empty');
});

it('fails closed on missing live ownership, changed scope, origin, PR, head and URLs', async () => {
  const absent = await fixture();

  absent.setScope(undefined);
  await expect(absent.service.view('ticket-1', context)).rejects.toMatchObject({
    code: 'unavailable',
  });
  expect(absent.commands).toEqual([]);

  const wrongTicket = await fixture();

  await expect(wrongTicket.service.view('ticket-other', context)).rejects.toMatchObject({
    code: 'stale',
  });
  expect(wrongTicket.commands).toEqual([]);

  for (const mutation of [
    (f: Awaited<ReturnType<typeof fixture>>) => {
      f.state.origin = 'https://github.com/other/repo.git';
    },
    (f: Awaited<ReturnType<typeof fixture>>) => {
      f.pr.headRefOid = OTHER_HEAD;
    },
    (f: Awaited<ReturnType<typeof fixture>>) => {
      f.pr.number = 43;
    },
    (f: Awaited<ReturnType<typeof fixture>>) => {
      f.pr.isCrossRepository = true;
    },
    (f: Awaited<ReturnType<typeof fixture>>) => {
      f.pr.url = 'https://github.com/other/repo/pull/42';
    },
  ]) {
    const f = await fixture();

    mutation(f);
    await expect(f.service.view('ticket-1', context)).rejects.toThrow();
    expect(f.state.logReads).toBe(0);
  }

  const otherBranch = await fixture();

  otherBranch.pr.headRefName = 'PROJ-1-elsewhere';
  await expect(otherBranch.service.view('ticket-1', context)).rejects.toThrow(
    "isn't on the pull request's branch",
  );

  const changed = await fixture();

  changed.state.intercept = async (argv) => {
    if (argv[1] === 'run' && argv[2] === 'list') {
      const scope = changed.scope();

      if (scope) scope.ownerId = 'other-owner';
    }
  };
  await expect(changed.service.view('ticket-1', context)).rejects.toMatchObject({
    code: 'stale',
  });
});

it('rejects unobserved, injected and mismatched run/job identities before reading logs', async () => {
  const f = await fixture();

  for (const id of [0, -1, Number.NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    await expect(f.service.jobs('ticket-1', id, context)).rejects.toMatchObject({
      code: 'invalid-request',
    });
    await expect(f.service.log('ticket-1', 7, id, context)).rejects.toMatchObject({
      code: 'invalid-request',
    });
  }

  expect(f.commands.length).toBe(0);
  await expect(f.service.jobs('ticket-1', 999, context)).rejects.toMatchObject({ code: 'stale' });
  await expect(f.service.log('ticket-1', 7, 999, context)).rejects.toMatchObject({
    code: 'stale',
  });
  expect(f.state.logReads).toBe(0);

  for (const fields of [
    { run_id: 8 },
    { head_sha: OTHER_HEAD },
    { run_attempt: 2 },
    { id: '--web' },
    { html_url: 'https://github.com/other/repo/actions/runs/7/job/9' },
    { html_url: 'https://github.com/example/fixture/actions/runs/8/job/9' },
  ]) {
    const bad = await fixture();

    Object.assign(bad.job, fields);
    await expect(bad.service.log('ticket-1', 7, 9, context)).rejects.toThrow();
    expect(bad.state.logReads).toBe(0);
  }

  for (const fields of [
    { databaseId: 8 },
    { headSha: OTHER_HEAD },
    { headBranch: 'main' },
    { attempt: 2 },
    { url: 'https://github.com/example/fixture/actions/runs/8' },
  ]) {
    const bad = await fixture();

    Object.assign(bad.runMetadata, fields);
    await expect(bad.service.jobs('ticket-1', 7, context)).rejects.toThrow();
    expect(bad.state.logReads).toBe(0);
  }
});

it('discards logs when ownership/head/run attempt/job drift after reading', async () => {
  for (const mutate of [
    (f: Awaited<ReturnType<typeof fixture>>) => {
      const scope = f.scope();

      if (scope) scope.ownerId = 'other-owner';
    },
    (f: Awaited<ReturnType<typeof fixture>>) => {
      const scope = f.scope();

      if (scope) scope.scopeId = 'execution-2';
    },
    (f: Awaited<ReturnType<typeof fixture>>) => {
      const scope = f.scope();

      if (scope) scope.binding.repo = 'other/repo';
    },
    (f: Awaited<ReturnType<typeof fixture>>) => {
      f.pr.headRefOid = OTHER_HEAD;
    },
    (f: Awaited<ReturnType<typeof fixture>>) => {
      f.runMetadata.attempt = 2;
    },
    (f: Awaited<ReturnType<typeof fixture>>) => {
      f.state.jobs = [];
      f.state.totalJobs = 0;
    },
    (f: Awaited<ReturnType<typeof fixture>>) => {
      f.job.head_sha = OTHER_HEAD;
    },
  ]) {
    const f = await fixture();

    f.state.afterLog = () => mutate(f);
    await expect(f.service.log('ticket-1', 7, 9, context)).rejects.toMatchObject({
      code: 'stale',
    });
    expect(f.state.logReads).toBe(1);
  }
});

// oxlint-disable-next-line visor/comments -- gh job log format with BOM per step
// A job log as readJobLog hands it over, like gh: job and step before each line, and a byte-order
// mark opening each step.
const githubJobLog = () =>
  [
    'unit\tSetup\t\uFEFF2026-11-10T12:00:00.1000000Z setup line',
    'unit\tUnit tests\t\uFEFF2026-11-10T12:00:02.1000000Z ##[group]Run bun test',
    ...Array.from(
      { length: 30_000 },
      (_, index) => `unit\tUnit tests\t2026-11-10T12:00:03.0000000Z line ${index} é😀`,
    ),
  ].join('\n');

it('serves a large log whole through the authenticated route, within the browser schema', async () => {
  const f = await fixture();

  f.job.steps = [
    { number: 1, name: 'Setup', status: 'completed', conclusion: 'success' },
    { number: 2, name: 'Unit tests', status: 'completed', conclusion: 'failure' },
  ];
  f.state.log = githubJobLog();
  expect(f.state.log.match(/\uFEFF/g)).toHaveLength(2);

  const api = mountRoutes(
    '/api',
    new Hono<ApiEnv>()
      .use(async (c, next) => {
        c.set('authorized', async () => true);
        await next();
      })
      .route(
        '/',
        createTicketCiRoutes({
          ci: f.service,
          links: async () => {
            throw new Error('Not used.');
          },
        }),
      ),
  );

  const response = await api.request('/api/tickets/ticket-1/ci/runs/7/jobs/9/log');

  const scope = f.scope();

  if (!scope) throw new Error('Expected an owned fixture scope.');

  const identity = {
    ticketId: 'ticket-1',
    scopeId: scope.scopeId,
    attemptId: scope.attemptId,
    repo: scope.binding.repo,
    pr: scope.binding.pr,
    head: scope.binding.expectedHead,
    branch: scope.binding.expectedBranch,
  };

  expect(response.status).toBe(200);
  expect(ciLogViewSchema(identity, 7, 9, 1).parse(await response.json())).toMatchObject({
    state: 'available',
    text: f.state.log,
    truncated: false,
  });
  expect(f.state.logReads).toBe(1);
});

it('bounds logs in bytes keeping their end, strips controls and fails honestly on unsupported logs', async () => {
  const f = await fixture();

  f.state.log =
    `${'é'.repeat(CI_LOG_MAX_BYTES / 2)}\n` +
    '\u001b]8;;https://unsafe.example.test\u0007link\u001b]8;;\u0007\u001b[31mred\u001b[0m\r\u0000\u202e\n';

  const result = await f.service.log('ticket-1', 7, 9, context);

  expect(result.state).toBe('available');

  if (result.state === 'available') {
    expect(result.truncated).toBe(true);
    expect(result.text).toBe('linkred\n');
  }

  expect(f.state.logAborted).toBe(false);

  const unsupported = await fixture();

  unsupported.state.logExit = 1;
  expect((await unsupported.service.log('ticket-1', 7, 9, context)).state).toBe('unavailable');
  expect(cleanJobLog('a\u001b[32mb\u001b[0m\t\n\u0000\r\u202e\uFEFF')).toEqual({
    text: 'ab\t\n\uFEFF',
    truncated: false,
  });
});

it('shares a log read between callers and attests jobs only after the log finishes', async () => {
  const f = await fixture();

  await f.service.log('ticket-1', 7, 9, context);

  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let signal: AbortSignal | undefined;

  f.state.log = 'unit\tTest\trefreshed';
  f.state.waitLog = async (value) => {
    signal = value;
    started.resolve();
    await release.promise;
  };

  const reads = f.state.jobReads;
  const controller = new AbortController();

  const leaving = f.service.log('ticket-1', 7, 9, withAbortSignal(controller.signal, context), {
    refresh: true,
  });

  const staying = f.service.log('ticket-1', 7, 9, context);

  await started.promise;
  expect(f.state.jobReads).toBe(reads);
  controller.abort();
  await expect(leaving).rejects.toMatchObject({ name: 'AbortError' });
  expect(signal?.aborted).toBe(false);
  release.resolve();
  expect(await staying).toMatchObject({ state: 'available', text: 'unit\tTest\trefreshed' });
  expect(f.state.jobReads).toBe(reads + 1);
  expect(f.state.logReads).toBe(2);
});

it('aborts an abandoned log download without starting post-log attestation', async () => {
  const f = await fixture();

  await f.service.jobs('ticket-1', 7, context);

  const started = Promise.withResolvers<void>();
  const reads = f.state.jobReads;

  f.state.waitLog = async (signal) => {
    started.resolve();
    await new Promise<void>((resolve) => {
      signal.addEventListener('abort', () => resolve(), { once: true });
    });
  };

  const controller = new AbortController();
  const pending = f.service.log('ticket-1', 7, 9, withAbortSignal(controller.signal, context));

  await started.promise;
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  await f.service.close();
  expect(f.state.logAborted).toBe(true);
  expect(f.state.jobReads).toBe(reads);
});

it('cancels all abandoned observations, isolates singleflight waiters and applies a total deadline', async () => {
  const f = await fixture();
  let entered: (() => void) | undefined;

  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });

  let release: (() => void) | undefined;

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  f.state.intercept = async (argv) => {
    if (argv[1] === 'pr' && argv[2] === 'view') {
      entered?.();
      await gate;
    }
  };

  const controller = new AbortController();
  const first = f.service.view('ticket-1', withAbortSignal(controller.signal, context));
  const second = f.service.view('ticket-1', context);

  await started;
  controller.abort(new DOMException('Fixture cancelled', 'AbortError'));
  await expect(first).rejects.toMatchObject({ name: 'AbortError' });
  release?.();
  expect((await second).state).toBe('ready');
  expect(
    f.commands.filter((item) => item.argv[1] === 'run' && item.argv[2] === 'list').length,
  ).toBe(1);

  const timeout = await fixture(25);
  const scope = timeout.scope();
  let operationSignal: AbortSignal | undefined;

  if (!scope) throw new Error('Expected a scope.');

  // oxlint-disable-next-line visor/comments
  // A local read checks its directory on disk before its first command, and a busy run can let the
  // deadline pass meanwhile. One from GitHub alone gets there without waiting, so the deadline
  // always lands on the command it must cancel.
  timeout.setScope({ ...scope, binding: { ...scope.binding, remote: true } });

  timeout.state.intercept = async (_argv, ctx) => {
    operationSignal = ctx.abortSignal;
    await new Promise<void>((resolve) => {
      ctx.abortSignal?.addEventListener('abort', () => resolve(), { once: true });
    });
  };
  await expect(timeout.service.view('ticket-1', context)).rejects.toMatchObject({
    name: 'TimeoutError',
  });
  expect(operationSignal?.aborted).toBe(true);
  expect(timeout.commands.length).toBe(1);

  const cancelled = await fixture();
  const stopped = new AbortController();

  stopped.abort();
  await expect(
    cancelled.service.view('ticket-1', withAbortSignal(stopped.signal, context)),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(cancelled.commands).toEqual([]);
});

it('expires observations and rechecks authorization even for cached views', async () => {
  // lru-cache dates entries by performance.now, which fake timers leave alone.
  vi.useFakeTimers();
  spyOn(performance, 'now').mockImplementation(() => Date.now());

  const f = await fixture(2000, 1000);

  await f.service.view('ticket-1', context);

  const children = f.commands.length;

  vi.advanceTimersByTime(999);
  await f.service.view('ticket-1', context);
  expect(f.commands.length).toBe(children);
  vi.advanceTimersByTime(2);
  f.state.runList[0] = { ...f.state.runList[0], status: 'queued', conclusion: '' };
  expect((await f.service.view('ticket-1', context)).runs[0]?.state).toBe('running');
  expect(f.commands.length).toBeGreaterThan(children);

  const refreshedChildren = f.commands.length;

  f.setScope(undefined);
  await expect(f.service.view('ticket-1', context)).rejects.toMatchObject({
    code: 'unavailable',
  });
  expect(f.commands.length).toBe(refreshedChildren);
});

it('aborts the underlying observation when its last caller cancels', async () => {
  const f = await fixture();
  let entered: (() => void) | undefined;

  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });

  let childSignal: AbortSignal | undefined;

  f.state.intercept = async (_argv, ctx) => {
    childSignal = ctx.abortSignal;
    entered?.();
    await new Promise<void>((resolve) => {
      ctx.abortSignal?.addEventListener('abort', () => resolve(), { once: true });
    });
  };

  const controller = new AbortController();
  const read = f.service.view('ticket-1', withAbortSignal(controller.signal, context));

  await started;
  controller.abort(new DOMException('Fixture cancelled', 'AbortError'));
  await expect(read).rejects.toMatchObject({ name: 'AbortError' });
  expect(childSignal?.aborted).toBe(true);
  expect(f.commands.length).toBe(1);
});

it('close waits for cancelled authoritative-scope attestation cleanup without starting a command', async () => {
  let entered: (() => void) | undefined;

  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });

  let cleaned = false;

  const service = createCiViewService({
    readJobLog: async () => '',
    resolveScope: async (_ticket, ctx) => {
      const signal = ctx.abortSignal;

      if (!signal) throw new Error('Expected bound request cancellation.');

      return new Promise<CiScope | undefined>((_resolve, reject) => {
        signal.addEventListener(
          'abort',
          () => {
            void Bun.sleep(25).then(() => {
              cleaned = true;
              reject(
                signal.reason instanceof Error
                  ? signal.reason
                  : new Error(typeof signal.reason === 'string' ? signal.reason : 'Aborted'),
              );
            });
          },
          { once: true },
        );
        entered?.();
      });
    },
    run: async () => {
      throw new Error('No execution is authorized.');
    },
  });

  const failed = service.view('ticket-1', context).then(
    () => undefined,
    (error: unknown) => error,
  );

  await started;
  await service.close();
  expect(cleaned).toBe(true);
  expect(await failed).toMatchObject({ name: 'AbortError' });
});

it('rejects excessive or malformed metadata instead of caching a false empty result', async () => {
  const excessive = await fixture();

  excessive.state.jobs = Array.from({ length: 51 }, () => excessive.job);
  excessive.state.totalJobs = 51;
  await expect(excessive.service.jobs('ticket-1', 7, context)).rejects.toMatchObject({
    code: 'unavailable',
  });

  const duplicate = await fixture();

  duplicate.state.jobs = [duplicate.job, duplicate.job];
  duplicate.state.totalJobs = 2;
  await expect(duplicate.service.jobs('ticket-1', 7, context)).rejects.toMatchObject({
    code: 'stale',
  });

  const huge = await fixture();

  huge.job.steps = [
    { number: 1, name: 'x'.repeat(300_000), status: 'completed', conclusion: 'success' },
  ];
  await expect(huge.service.jobs('ticket-1', 7, context)).rejects.toMatchObject({
    code: 'unavailable',
  });
  expect(huge.state.logReads).toBe(0);

  const count = huge.commands.length;

  await expect(huge.service.jobs('ticket-1', 7, context)).rejects.toThrow();
  expect(huge.commands.length).toBe(count);
});

it('leaves out a step it cannot show, keeps the others and reads the job as partial', async () => {
  const f = await fixture();

  f.job.steps = [
    { number: 1, name: 'Install', status: 'completed', conclusion: 'success' },
    { number: 2, name: 'x'.repeat(301), status: 'completed', conclusion: 'success' },
    { number: 3, name: 'unsafe\u202e', status: 'completed', conclusion: 'success' },
    { number: 0, name: 'Numberless', status: 'completed', conclusion: 'success' },
    { number: 5, name: 'Test', status: 'completed', conclusion: 'failure' },
  ];

  const view = await f.service.jobs('ticket-1', 7, context);

  expect(view.jobs[0]?.steps?.map((step) => step.name)).toEqual(['Install', 'Test']);
  expect(view.state).toBe('partial');
  expect(f.state.logReads).toBe(0);
});

it('reads a pull request the worktree doesn’t hold from GitHub alone, never its checkout', async () => {
  const f = await fixture();
  const scope = f.scope();

  if (!scope) throw new Error('Expected a scope.');

  f.state.origin = 'https://github.com/example/elsewhere.git';
  f.setScope({ ...scope, binding: { ...scope.binding, remote: true } });

  const view = await f.service.view('ticket-1', context);

  expect(view.runs.map((run) => run.id)).toEqual([7]);
  expect(f.commands.some((command) => command.argv[0] === 'git')).toBe(false);
  expect(f.commands.every((command) => command.argv.includes('github.com/example/fixture'))).toBe(
    true,
  );

  await f.service.close();
});

it.each([['in_progress', 'failure', 'running']] as const)(
  'ticket run, job and step agree for %s/%s',
  async (status, conclusion, expected) => {
    const f = await fixture();

    f.state.runList[0] = { ...f.state.runList[0], status, conclusion };
    Object.assign(f.job, {
      status,
      conclusion,
      steps: [{ number: 1, name: 'Run', status, conclusion }],
    });

    const stateOf = (value: { state: string }) => value.state;
    const view = await f.service.view('ticket-1', context);
    const jobs = await f.service.jobs('ticket-1', 7, context);

    expect(view.runs.map(stateOf)).toEqual([expected]);
    expect(jobs.jobs.map(stateOf)).toEqual([expected]);
    expect(jobs.jobs[0]?.steps?.map(stateOf)).toEqual([expected]);
  },
);
