import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { Harness, MemoryStorage } from '@earendil-works/pi-durable';
import { NEEDS_EVENT, NeedsSchema } from '@visor/shared/needs-you/needs-you-rows';
import { RequestError } from '@visor/shared/responses';

import { createAuthFixture } from '~/server/auth/auth.fixture';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { JIRA_LOGIN } from '~/server/jira/login.fixture';
import { openApplication } from '~/server/runtime/application';
import { FIXTURE_OWNER, seedProjects } from '~/server/runtime/application.fixture';
import type { Config } from '~/server/runtime/config';
import { loadConfig } from '~/server/runtime/config.fixture';
import type { ApplicationOptions } from '~/server/runtime/options';
import { createMemorySettings } from '~/server/settings/settings.fixture';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';
import { ManagedError } from '~/server/workspaces/managed-cli';

import { createApiHandler } from './api';

const exec = promisify(execFile);

type IntegrationCommands = NonNullable<ApplicationOptions['integrationCommands']>;

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  mock.restore();

  for (const close of cleanups.splice(0).reverse()) await close();
});

const routeModels = () => {
  const scripted = fauxProvider({
    provider: 'route-fixture',
    models: [{ id: 'fixture' }],
  });

  scripted.setResponses([fauxAssistantMessage('Scripted route fixture; no action was taken.')]);

  const models = createModels();

  models.setProvider(scripted.provider);

  return models;
};

const skipHarnessResume = () => {
  const open = Harness.open;

  spyOn(Harness, 'open').mockImplementation(async (storage, options, context) => {
    const harness = await open(storage, options, context);

    spyOn(harness, 'resume').mockImplementation(() => {});

    return harness;
  });
};

const openRouteApplication = (config: Config, integrationCommands?: IntegrationCommands) => {
  const models = routeModels();

  return openApplication({
    ...(integrationCommands ? { integrationCommands } : {}),
    config,
    settings: createMemorySettings(config),
    secrets: createMemorySecretRows(integrationCommands?.jiraRest ? { jira: JIRA_LOGIN } : {}),
    storage: new MemoryStorage(),
    modelOptions: {
      createRuntime: async () =>
        Object.assign(models, { registerNativeProvider: models.setProvider.bind(models) }),
      readGlobalSettings: () => ({}),
    },
    owner: FIXTURE_OWNER,
    jiraReader: async () => [],
  });
};

const signIn = async (
  request: (path: string, cookie?: string, method?: string) => Promise<Response>,
) => {
  const response = await request('/api/auth/sign-in', undefined, 'POST');

  expect(response.status).toBe(200);

  const cookie = response.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error('Expected a session cookie.');

  return cookie;
};

const start = async (workspace?: string, integrationCommands?: IntegrationCommands) => {
  const config = loadConfig({
    WORKSPACE: workspace,
    JIRA_WORKSPACE: workspace ?? tmpdir(),
    VISOR_PROVIDER: 'route-fixture',
    VISOR_MODEL: 'fixture',
  });

  skipHarnessResume();

  const app = await openRouteApplication(config, integrationCommands);

  const linked = config.jiraProjects?.PROJ ?? [];

  if (linked.length) await seedProjects(app, linked);

  await app.jira.createTicket({ key: 'PROJ-1234', summary: 'Diff route fixture', description: '' });

  if (!workspace) await app.conversations.stop('PROJ-1234');

  const owner = await createAuthFixture(config.origin);
  const api = createApiHandler(app, config, owner.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await owner.close();
  });

  const request = (
    path: string,
    cookie?: string,
    method = 'GET',
    input: unknown = owner.credentials,
    headers: Record<string, string> = {},
  ) =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        method,
        headers: {
          Host: new URL(config.origin).host,
          Origin: config.origin,
          ...(cookie ? { Cookie: cookie } : {}),
          ...headers,
        },
        ...(method === 'POST' ? { body: JSON.stringify(input) } : {}),
      }),
    );

  return { app, request, login: () => signIn(request) };
};

it("reads the model catalog and saves only a known model's favorite", async () => {
  const { app, request, login } = await start();
  const favorite = spyOn(app.models, 'setSettingsModelFavorite');
  const input = { provider: 'route-fixture', modelId: 'fixture', favorite: true };
  const cookie = await login();
  const response = await request('/api/models', cookie);

  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    availability: 'known',
    models: [{ provider: 'route-fixture', id: 'fixture' }],
  });
  expect((await request('/api/model-favorites', cookie, 'POST', input)).status).toBe(200);
  expect(favorite).toHaveBeenCalledWith(input);
  expect(
    (await request('/api/model-favorites', cookie, 'POST', { ...input, unknown: true })).status,
  ).toBe(400);

  const unknown = await request('/api/model-favorites', cookie, 'POST', {
    ...input,
    modelId: 'invented',
  });

  expect(unknown.status).toBe(400);
  expect(await unknown.json()).toMatchObject({ error: expect.stringContaining('Only known') });
});

it("reads and streams Needs you from the app's own sources", async () => {
  const { app, request, login } = await start();

  spyOn(app.panels.github, 'readPulls').mockResolvedValue({
    login: 'owner',
    authored: [],
    reviewing: [],
  });

  const cookie = await login();
  const response = await request('/api/needs?timeZone=America%2FNew_York', cookie);

  expect(response.status).toBe(200);
  expect(NeedsSchema.safeParse(await response.json())).toMatchObject({ success: true });

  const stream = await request('/api/needs/events?timeZone=America%2FNew_York', cookie);
  const reader = stream.body?.getReader();

  expect(new TextDecoder().decode((await reader?.read())?.value)).toStartWith(
    `event: ${NEEDS_EVENT}\n`,
  );
  await reader?.cancel();
});

it('reads GitHub and Jira again for Needs you after a write through Visor', async () => {
  const offline = async () => {
    throw new Error('Nothing answers in this test.');
  };

  const { app, request, login } = await start(undefined, {
    gh: offline,
    jiraRest: () => ({
      request: offline,
      site: 'https://jira.example.test',
      avatar: offline,
      attachment: offline,
    }),
  });

  const pulls = spyOn(app.panels.github, 'readPulls').mockResolvedValue({
    login: 'owner',
    authored: [],
    reviewing: [],
  });

  const issues = spyOn(app.panels.jira(), 'board').mockResolvedValue([]);
  const ready = spyOn(app.panels.github, 'ready').mockResolvedValue(undefined);
  const cookie = await login();
  const needs = () => request('/api/needs', cookie);

  await request('/api/github/pulls', cookie);
  await needs();
  await needs();

  const [pullReads, issueReads] = [pulls.mock.calls.length, issues.mock.calls.length];

  expect(pullReads).toBeGreaterThan(0);
  expect(issueReads).toBeGreaterThan(0);

  expect((await request('/api/github/pulls/owner/app/1/ready', undefined, 'POST', {})).status).toBe(
    401,
  );
  await needs();
  expect(pulls).toHaveBeenCalledTimes(pullReads);

  expect((await request('/api/github/pulls/owner/app/1/ready', cookie, 'POST', {})).status).toBe(
    200,
  );
  expect(ready).toHaveBeenCalledWith({ repository: 'owner/app', number: 1 });
  await needs();
  expect(pulls).toHaveBeenCalledTimes(pullReads + 1);
  expect(issues).toHaveBeenCalledTimes(issueReads);

  await request('/api/github/pulls', cookie);

  const afterRead = pulls.mock.calls.length;

  await needs();
  expect(pulls).toHaveBeenCalledTimes(afterRead);

  await request('/api/jira/issues/PROJ-1/transitions', cookie, 'POST', { id: '31' });
  await needs();
  expect(issues).toHaveBeenCalledTimes(issueReads + 1);
});

it('passes a voice ask on to Home Assistant', async () => {
  const { app, request, login } = await start();

  const ask = spyOn(app.homeAssistant, 'ask').mockResolvedValue({
    speech: 'It is 21 degrees.',
    listen: false,
  });

  const response = await request('/api/voice/ask', await login(), 'POST', { text: 'How warm?' });

  expect(response.status).toBe(200);
  expect(ask).toHaveBeenCalledWith({ text: 'How warm?' });
});

it('reads the servers for a known range and id, with Beszel not set up', async () => {
  const { request, login } = await start();
  const cookie = await login();
  const overview = await request('/api/servers?range=1w', cookie);

  expect(overview.status).toBe(200);
  expect(await overview.json()).toEqual({
    connected: false,
    range: '1w',
    systems: [],
    notices: [],
  });
  expect((await request('/api/servers?range=2y', cookie)).status).toBe(400);
  expect((await request('/api/servers/Not-An-Id', cookie)).status).toBe(404);
  expect((await request('/api/beszel', cookie)).status).toBe(200);
});

const ticketActionTests = () => {
  it('validates ticket actions before invoking the application', async () => {
    const { app, request, login } = await start();
    const approve = spyOn(app.conversations, 'approve').mockResolvedValue();
    const setMode = spyOn(app.conversations, 'setMode').mockResolvedValue();

    const message = spyOn(app.conversations, 'message').mockResolvedValue();

    const reply = { content: 'Use bun test.', requestId: 'reply-request-1' };
    const cookie = await login();

    expect(
      (await request('/api/tickets/PROJ-1234/mode', cookie, 'POST', { mode: 'reckless' })).status,
    ).toBe(400);
    expect(
      (await request('/api/tickets/PROJ-1234/messages', cookie, 'POST', { content: '' })).status,
    ).toBe(400);
    expect(approve).not.toHaveBeenCalled();
    expect(setMode).not.toHaveBeenCalled();
    expect(message).not.toHaveBeenCalled();

    for (const body of [{}, { stage: 7 }]) {
      expect((await request('/api/tickets/PROJ-1234/approve', cookie, 'POST', body)).status).toBe(
        400,
      );
    }

    expect(
      (await request('/api/tickets/PROJ-1234/approve', cookie, 'POST', { stage: 'plan' })).status,
    ).toBe(200);
    expect(
      (await request('/api/tickets/PROJ-1234/mode', cookie, 'POST', { mode: 'auto' })).status,
    ).toBe(200);
    expect((await request('/api/tickets/PROJ-1234/messages', cookie, 'POST', reply)).status).toBe(
      202,
    );
    expect(approve).toHaveBeenCalledTimes(1);
    expect(approve).toHaveBeenCalledWith('PROJ-1234', 'plan');
    expect(setMode).toHaveBeenCalledWith('PROJ-1234', 'auto');
    expect(message).toHaveBeenCalledWith('PROJ-1234', reply.content, 'steer', reply.requestId, [], {
      handOffs: [],
    });
  });
};

const jiraStartActionTests = () => {
  it('refuses the place an older app picks for an assigned ticket’s Start', async () => {
    const { app, request, login } = await start();
    const cookie = await login();

    spyOn(app.jira, 'readAssignedJiraTickets').mockResolvedValue([
      { key: 'PROJ-1234', summary: 'Fixture', description: '' },
    ]);

    const createTicket = spyOn(app.jira, 'createTicket').mockRejectedValue(new Error('started'));

    const response = await request('/api/jira/PROJ-1234/start', cookie, 'POST', {
      workspaceRuntime: 'vm',
    });

    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain('Update it');
    expect(createTicket).not.toHaveBeenCalled();
  });

  it.each([
    [new ManagedError('Setup files must stay inside the repository: ../x'), 409],
    [new RequestError('unavailable', 'The configured model is unavailable.'), 503],
  ] as const)('reports %s when an assigned ticket cannot start', async (error, status) => {
    const { app, request, login } = await start();
    const cookie = await login();

    spyOn(app.jira, 'readAssignedJiraTickets').mockResolvedValue([
      { key: 'PROJ-1234', summary: 'Fixture', description: '' },
    ]);
    spyOn(app.jira, 'createTicket').mockRejectedValue(error);

    const response = await request('/api/jira/PROJ-1234/start', cookie, 'POST', {});

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code: error.code, error: error.message });
  });
};

describe('ticket action API', () => {
  ticketActionTests();
  jiraStartActionTests();
});

const settings = { provider: 'route-fixture', modelId: 'fixture', thinkingLevel: 'off' };

const ticketSettingsTests = () => {
  it('returns authoritative choices and the updated model choice without caching', async () => {
    const { request, login } = await start();
    const cookie = await login();
    const catalog = await request('/api/tickets/PROJ-1234/models', cookie);

    expect(catalog.status).toBe(200);
    expect(await catalog.json()).toMatchObject({
      models: [{ provider: 'route-fixture', id: 'fixture', thinkingLevels: ['off'] }],
      workspace: { path: null, branch: null },
    });

    const response = await request('/api/tickets/PROJ-1234/settings', cookie, 'POST', settings);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      model: expect.objectContaining({ provider: 'route-fixture', id: 'fixture' }),
      thinkingLevel: 'off',
      fast: false,
    });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(catalog.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });
};

const ticketSettingsValidationTests = () => {
  it('rejects malformed, unsupported, oversized, missing-ticket, and wrong-method requests', async () => {
    const { app, request, login } = await start();
    const cookie = await login();

    for (const input of [
      null,
      [],
      {},
      { ...settings, thinkingLevel: 'turbo' },
      { ...settings, thinkingLevel: 'high' },
      { ...settings, provider: 'openai', modelId: 'gpt-6-sol' },
    ]) {
      expect((await request('/api/tickets/PROJ-1234/settings', cookie, 'POST', input)).status).toBe(
        400,
      );
    }

    const update = spyOn(app.models, 'updateSettings');

    update.mockClear();

    const oversized = await request('/api/tickets/PROJ-1234/settings', cookie, 'POST', {
      ...settings,
      modelId: 'x'.repeat(65_536),
    });

    expect(oversized.status).toBe(400);
    expect(await oversized.json()).toEqual({
      code: 'invalid-request',
      error: 'Request is too large.',
    });
    expect(update).not.toHaveBeenCalled();
    expect((await request('/api/tickets/PROJ-9999/models', cookie)).status).toBe(404);
    expect(
      (await request('/api/tickets/PROJ-9999/settings', cookie, 'POST', settings)).status,
    ).toBe(404);
    expect((await request('/api/tickets/PROJ-1234/models', cookie, 'POST', settings)).status).toBe(
      404,
    );
    expect((await request('/api/tickets/PROJ-1234/settings', cookie)).status).toBe(404);
  });
};

describe('ticket model and settings API', () => {
  ticketSettingsTests();
  ticketSettingsValidationTests();
});

describe('ticket model favorites API', () => {
  it('validates explicit favorite changes before invoking the app', async () => {
    const { app, request, login } = await start();
    const answer = { favorites: ['alpha/fixture'] };
    const favorite = spyOn(app.models, 'setModelFavorite').mockResolvedValue(answer);
    const path = '/api/tickets/PROJ-1234/model-favorites';
    const input = { provider: 'alpha', modelId: 'fixture', favorite: true };
    const cookie = await login();

    for (const value of [
      null,
      {},
      { ...input, favorite: 'true' },
      { ...input, toggle: true },
      { ...input, provider: 'x'.repeat(101) },
      { ...input, modelId: 'x'.repeat(201) },
      { ...input, modelId: 'x'.repeat(70_000) },
    ]) {
      expect((await request(path, cookie, 'POST', value)).status).toBe(400);
    }

    expect(favorite).not.toHaveBeenCalled();
    expect((await request(path, cookie)).status).toBe(404);

    const result = await request(path, cookie, 'POST', input);

    expect(result.status).toBe(200);
    expect(result.headers.get('Cache-Control')).toBe('no-store');
    expect(await result.json()).toEqual(answer);
    expect(favorite).toHaveBeenCalledTimes(1);
    expect(favorite).toHaveBeenCalledWith('PROJ-1234', input);
  });
});

const diffScopeTests = () => {
  it('validates scope, defaults to working, and returns missing-workspace unavailability without a patch', async () => {
    const { app, request, login } = await start();
    const cookie = await login();
    const snapshot = spyOn(app.conversations, 'snapshot');

    for (const query of [
      '?scope=invalid',
      '?scope=',
      '?scope=HEAD',
      '?scope=working&scope=branch',
      '?scope=commit:HEAD',
      '?scope=commit:abc',
      '?scope=commit:0123456--output=x',
    ]) {
      expect((await request(`/api/tickets/PROJ-1234/diff${query}`, cookie)).status).toBe(400);
    }

    expect(snapshot).not.toHaveBeenCalled();

    for (const [query, scope] of [
      ['', 'working'],
      ['?scope=working', 'working'],
      ['?scope=branch', 'branch'],
      ['?scope=commit:0123456789abc', 'commit:0123456789abc'],
    ]) {
      const response = await request(`/api/tickets/PROJ-1234/diff${query}`, cookie);

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        available: false,
        scope,
        reason: 'The worktree is created when Reproduce begins.',
      });
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    }
  });

  it('preserves missing-ticket and read-only method behavior', async () => {
    const { request, login } = await start();
    const cookie = await login();

    expect((await request('/api/tickets/PROJ-9999/diff?scope=working', cookie)).status).toBe(404);
    expect(
      (await request('/api/tickets/PROJ-1234/diff?scope=working', cookie, 'POST')).status,
    ).toBe(404);
  });
};

const liveDiffTests = () => {
  it('returns the requested live ticket workspace diff through the guarded handler', async () => {
    const directory = await realpath(await mkdtemp(join(tmpdir(), 'visor-diff-api-')));

    cleanups.push(() => rm(directory, { recursive: true, force: true }));

    const git = async (...args: string[]) =>
      exec('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
        cwd: directory,
        env: { PATH: process.env.PATH, HOME: directory, GIT_CONFIG_NOSYSTEM: '1' },
      });

    await git('init', '-b', 'main');
    await writeFile(join(directory, 'file.txt'), 'original\n');
    await git('add', 'file.txt');
    await git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '-m',
      'Fixture',
    );
    await git('checkout', '-b', 'PROJ-1234');
    await writeFile(join(directory, 'file.txt'), 'ticket change\n');

    const { app, request, login } = await start(directory);

    const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[
      'PROJ-1234'
    ];

    if (!id) throw new Error('Missing fixture ticket.');

    await app.harness.commit(async (tx) => {
      const { item } = await tx.doc(ItemDoc, id);

      if (item) item.workspace = directory;
    }, BACKGROUND_CONTEXT);

    const cookie = await login();

    for (const scope of ['working', 'branch']) {
      const response = await request(`/api/tickets/PROJ-1234/diff?scope=${scope}`, cookie);

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        available: true,
        scope,
        branch: 'PROJ-1234',
        untracked: [],
        patch: expect.stringContaining('+ticket change'),
      });
    }
  });
};

it('reads calendar planned items from the narrower readers without loading the full dashboard', async () => {
  const { app, request, login } = await start();
  const cookie = await login();

  const created = await request('/api/todos', cookie, 'POST', {
    title: 'File taxes',
    notes: '',
    dueAt: '2030-03-10T12:00:00.000Z',
  });

  expect(created.status).toBe(201);

  const dashboard = spyOn(app, 'dashboard');
  const path = '/api/calendar/planned?start=2030-03-01&end=2030-04-01&timeZone=UTC';
  const response = await request(path, cookie);

  expect(response.status).toBe(200);
  expect(dashboard).not.toHaveBeenCalled();
  expect(await response.json()).toEqual([
    expect.objectContaining({
      kind: 'todo',
      title: 'File taxes',
      day: '2030-03-10',
      at: '2030-03-10T12:00:00.000Z',
    }),
  ]);
});

describe('ticket diff API', () => {
  diffScopeTests();
  liveDiffTests();
});
