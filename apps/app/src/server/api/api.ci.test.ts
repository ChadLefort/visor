import { afterEach, expect, it, mock, spyOn } from 'bun:test';
import { tmpdir } from 'node:os';

import { createModels } from '@earendil-works/pi-ai/models';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { Harness, MemoryStorage } from '@earendil-works/pi-durable';
import { ticketExternalLinksSchema } from '@visor/shared/ci/view';
import type {
  CiIdentity,
  CiJobsView,
  CiLogView,
  CiView,
  TicketExternalLinks,
} from '@visor/shared/ci/view';
import * as z from 'zod/mini';

import { createAuthFixture } from '~/server/auth/auth.fixture';
import { parseJiraIssues } from '~/server/jira/jira';
import { openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { createApiHandler } from './api';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  mock.restore();

  for (const close of cleanups.splice(0).reverse()) {
    await close();
  }
});

const identity: CiIdentity = {
  ticketId: 'PROJ-1',
  scopeId: 'scope-1',
  attemptId: 'attempt-1',
  repo: 'example/fixture',
  pr: 42,
  head: 'a'.repeat(40),
  branch: 'PROJ-1-feature',
};

const unavailable = { state: 'unavailable' as const, reason: 'No observed source.' };

const view: CiView = {
  identity,
  observedAt: '2026-10-16T12:00:00.000Z',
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
  state: 'empty',
  runId: 7,
  attempt: 1,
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
  state: 'available',
  text: 'fixture output',
  truncated: false,
};

const links: TicketExternalLinks = {
  ticketId: 'PROJ-1',
  identity: null,
  jira: unavailable,
  github: unavailable,
  repository: unavailable,
};

const skipHarnessResume = () => {
  const open = Harness.open;

  spyOn(Harness, 'open').mockImplementation(async (storage, options, context) => {
    const harness = await open(storage, options, context);

    spyOn(harness, 'resume').mockImplementation(() => {});

    return harness;
  });
};

const start = async (live = false) => {
  const config = loadConfig(
    live
      ? {
          JIRA_WORKSPACE: tmpdir(),
          VISOR_PROVIDER: 'fixture-ci',
          VISOR_MODEL: 'fixture',
        }
      : {},
  );

  const models = createModels();

  models.setProvider(
    fauxProvider({ provider: 'fixture-ci', models: [{ id: 'fixture' }] }).provider,
  );

  skipHarnessResume();

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: {
      createRuntime: async () =>
        Object.assign(models, { registerNativeProvider: models.setProvider.bind(models) }),
      readGlobalSettings: () => ({}),
    },
  });

  const fixture = await createAuthFixture(config.origin);

  const signed = await fixture.auth.signIn(
    new Headers({ origin: config.origin }),
    fixture.credentials,
  );

  const cookie = signed.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');

  const api = createApiHandler(app, config, fixture.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await fixture.close();
  });

  const request = (path: string, options: RequestInit = {}, authenticated = true) =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        ...options,
        headers: {
          host: new URL(config.origin).host,
          origin: config.origin,
          ...(authenticated ? { cookie } : {}),
          ...Object.fromEntries(new Headers(options.headers)),
        },
      }),
    );

  return { app, api, request };
};

it('dispatches all four authenticated no-store read routes without workflow mutations', async () => {
  const { app, request } = await start();
  const source = spyOn(app.ticketCi, 'links').mockResolvedValue(links);
  const discovery = spyOn(app.ticketCi.ci, 'view').mockResolvedValue(view);
  const readJobs = spyOn(app.ticketCi.ci, 'jobs').mockResolvedValue(jobs);
  const readLog = spyOn(app.ticketCi.ci, 'log').mockResolvedValue(log);
  const admit = spyOn(app.jira, 'createTicket');
  const routes = ['links', 'ci', 'ci/runs/7/jobs', 'ci/runs/7/jobs/9/log?refresh=1'];

  for (const route of routes) {
    const path = `/api/tickets/PROJ-1/${route}`;

    expect((await request(path, {}, false)).status).toBe(401);
    expect((await request(path, { headers: { origin: 'https://foreign.invalid' } })).status).toBe(
      403,
    );
    expect((await request(path, { headers: { host: 'foreign.invalid' } })).status).toBe(403);
  }

  expect(source).not.toHaveBeenCalled();
  expect(discovery).not.toHaveBeenCalled();
  expect(readJobs).not.toHaveBeenCalled();
  expect(readLog).not.toHaveBeenCalled();

  for (const [index, route] of routes.entries()) {
    const response = await request(`/api/tickets/PROJ-1/${route}`);

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await response.json()).toEqual([links, view, jobs, log][index]);
  }

  expect(readJobs.mock.calls[0]?.slice(0, 2)).toEqual(['PROJ-1', 7]);
  expect(readLog.mock.calls[0]?.slice(0, 3)).toEqual(['PROJ-1', 7, 9]);
  expect(readLog.mock.calls[0]?.[4]).toEqual({ refresh: true });
  expect(admit).not.toHaveBeenCalled();

  for (const route of [
    'ci?repo=other/repo',
    'ci/runs/01/jobs',
    'ci/runs/7/jobs/0/log',
    'ci/runs/7/jobs/9/log?refresh=1&refresh=1',
  ]) {
    expect((await request(`/api/tickets/PROJ-1/${route}`)).status).toBe(400);
  }

  expect((await request('/api/tickets/PROJ-1/ci', { method: 'POST' })).status).toBe(404);
  expect(discovery).toHaveBeenCalledTimes(1);
  expect(readJobs).toHaveBeenCalledTimes(1);
  expect(readLog).toHaveBeenCalledTimes(1);
});

it('discards a pending log after sign-out without returning its content', async () => {
  const { app, request } = await start();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  spyOn(app.ticketCi.ci, 'log').mockImplementation(async () => {
    entered.resolve();
    await release.promise;

    return log;
  });

  const pending = request('/api/tickets/PROJ-1/ci/runs/7/jobs/9/log');

  await entered.promise;
  expect((await request('/api/auth/sign-out', { method: 'POST', body: '{}' })).status).toBe(200);
  release.resolve();

  const response = await pending;

  expect(response.status).toBe(401);
  expect(await response.text()).not.toContain(log.text);
});

it('API close aborts and drains a running CI reader before application storage closes', async () => {
  const { app, api, request } = await start();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let cleaned = false;

  spyOn(app.ticketCi.ci, 'log').mockImplementation(async (_key, _run, _job, context) => {
    const signal = context.abortSignal;

    if (!signal) {
      throw new Error('Expected request cancellation.');
    }

    entered.resolve();
    await new Promise<void>((resolve) => {
      signal.addEventListener('abort', () => resolve(), { once: true });
    });
    await release.promise;
    cleaned = true;
    signal.throwIfAborted();

    return log;
  });

  const pending = request('/api/tickets/PROJ-1/ci/runs/7/jobs/9/log');

  await entered.promise;
  let drained = false;

  const closing = api.close().then(() => {
    drained = true;
  });

  await Promise.resolve();
  expect(drained).toBe(false);
  expect((await request('/api/session')).status).toBe(503);
  release.resolve();
  await closing;
  expect(cleaned).toBe(true);
  expect((await pending).status).toBe(499);

  const ciClose = spyOn(app.ticketCi, 'close').mockImplementation(async () => {
    expect(cleaned).toBe(true);
  });

  const sdkClose = spyOn(app.harness, 'close');

  await app.close();
  expect(ciClose).toHaveBeenCalledTimes(1);
  expect(sdkClose).toHaveBeenCalledTimes(1);
});

it('persists only original parser-proven live Jira admission links through the real application', async () => {
  const { app, request } = await start(true);

  const source = parseJiraIssues(
    JSON.stringify([
      {
        key: 'PROJ-1',
        self: 'https://jira.fixture.invalid/rest/api/3/issue/1',
        fields: { summary: 'Fixture', description: '' },
      },
    ]),
  )[0];

  if (!source) {
    throw new Error('Missing parsed fixture.');
  }

  await app.jira.createTicket(source);

  const response = await request('/api/tickets/PROJ-1/links');
  const value: unknown = await response.json();

  expect(response.status).toBe(200);
  expect(z.validate(ticketExternalLinksSchema('PROJ-1'), value)).toBe(true);

  if (!z.validate(ticketExternalLinksSchema('PROJ-1'), value)) {
    throw new Error('Invalid fixture response.');
  }

  expect(value.jira).toEqual({
    state: 'available',
    url: 'https://jira.fixture.invalid/browse/PROJ-1',
  });
  expect(value.github.state).toBe('unavailable');

  const forgedTicket = {
    key: 'PROJ-2',
    summary: 'Forged source',
    description: '',
    jiraLink: {
      state: 'available',
      url: 'https://forged.invalid/browse/PROJ-2',
    },
  };

  await app.jira.createTicket(forgedTicket);

  const forged: unknown = await (await request('/api/tickets/PROJ-2/links')).json();

  expect(forged).toMatchObject({ ticketId: 'PROJ-2' });

  if (!z.validate(ticketExternalLinksSchema('PROJ-2'), forged)) {
    throw new Error('Invalid fixture response.');
  }

  expect(forged.jira.state).toBe('unavailable');
});
