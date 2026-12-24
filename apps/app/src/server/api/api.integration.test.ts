import { afterEach, describe, expect, it, mock, spyOn, vi } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { LiveDoc, MemoryStorage, UserEntry } from '@earendil-works/pi-durable';
import type { TaskId } from '@earendil-works/pi-durable';
import { SERVER_API_LEVEL } from '@visor/shared/auth/auth';
import { MERMAID_SCRIPT_PATH } from '@visor/shared/chats/artifacts';
import type { CreateTicket } from '@visor/shared/chats/ticket';
import { HOME_ASSISTANT_VOICE_PATH } from '@visor/shared/integrations/home-assistant';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';
import { LINK_SYNC_PATH, LINKED_SIGN_IN_PATH } from '@visor/shared/link/link';
import { applyPatch, PATCH_GROWTH_HEADERS } from '@visor/shared/streams/snapshot-patch';
import { SSE_PING_MS } from '@visor/shared/streams/transport';
import { eventually } from '@visor/testing/eventually.fixture';

import { createAuthFixture } from '~/server/auth/auth.fixture';
import { session } from '~/server/database/schema';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { createInProgressReader, JiraDoc } from '~/server/jira/jira';
import { JiraSourceLinkDoc, rememberJiraSource } from '~/server/jira/source-links';
import { openApplication } from '~/server/runtime/application';
import {
  createFixtureModels,
  seedProjects,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { durableId } from '~/server/runtime/durable-ids';
import { TRANSCRIPT_PAGE } from '~/server/runtime/snapshot/snapshot-messages';
import { createMemorySettings } from '~/server/settings/settings.fixture';
import { sharingClientHeader } from '~/server/sharing/client-header';
import { BoardDoc, TodosDoc } from '~/server/workflow/documents';

import { rejectUntrustedRequest } from '../auth/request-policy';
import { createApiHandler } from './api';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  mock.restore();
  vi.useRealTimers();

  for (const close of cleanups.splice(0)) await close();
});

const signIn = async (
  request: (path: string, init?: RequestInit) => Promise<Response>,
  credentials: unknown,
) => {
  const response = await request('/api/auth/sign-in', {
    method: 'POST',
    body: JSON.stringify(credentials),
  });

  expect(response.status).toBe(200);
  expect(await response.clone().json()).toMatchObject({
    authenticated: true,
    requiresAuth: true,
  });

  const cookie = response.headers.getSetCookie()[0]?.split(';')[0];

  if (!cookie) throw new Error('Login did not set a session cookie.');

  return { response, cookie };
};

const start = async ({
  env = {},
  jiraReader,
  integrationCommands,
}: {
  env?: NodeJS.ProcessEnv;
  jiraReader?: (signal: AbortSignal) => Promise<CreateTicket[]>;
  integrationCommands?: Parameters<typeof openApplication>[0]['integrationCommands'];
} = {}) => {
  const repository = await mkdtemp(join(tmpdir(), 'visor-jira-repo-'));
  const config = loadConfig({ JIRA_WORKSPACE: repository, ...env });
  const fixture = await createAuthFixture(config.origin);

  const app = await openApplication({
    config,
    settings: createMemorySettings(config),
    secrets: createMemorySecretRows(),
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    owner: fixture.owner,
    piForkRoot: join(dirname(fixture.database), 'pi-exports'),
    ...(integrationCommands ? { integrationCommands } : {}),
    ...(jiraReader || !integrationCommands
      ? {
          jiraReader:
            jiraReader ?? mock(async (_signal: AbortSignal): Promise<CreateTicket[]> => []),
        }
      : {}),
  });

  await seedProjects(app, [repository]);

  const api = createApiHandler(app, config, fixture.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await fixture.close();
    await rm(repository, { recursive: true, force: true });
  });

  const request = (path: string, init: RequestInit = {}, address?: string) => {
    const headers = new Headers({
      host: new URL(config.origin).host,
      origin: config.origin,
      ...Object.fromEntries(new Headers(init.headers)),
    });

    return api.fetch(new Request(`${config.origin}${path}`, { ...init, headers }), address);
  };

  const login = () => signIn(request, fixture.credentials);

  const expire = () =>
    fixture.store.db
      .update(session)
      .set({ expiresAt: new Date(0) })
      .run();

  return { ...fixture, app, api, request, config, login, expire, jiraReader };
};

it("serves its own Mermaid to a diagram's opaque origin, with no session, under the artifacts' rules", async () => {
  const f = await start();

  // As a sandboxed artifact's script tag asks: cross-site, no Origin and no cookie.
  const headers = { origin: '', 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'script' };
  const response = await f.request(MERMAID_SCRIPT_PATH, { headers });

  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
  expect(response.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(response.headers.get('content-security-policy')).toContain(
    'sandbox allow-scripts allow-popups',
  );
  expect(await response.text()).toContain('Third-party notices for mermaid');

  const elsewhere = await f.request(MERMAID_SCRIPT_PATH, {
    headers: { ...headers, host: 'evil.test' },
  });

  expect(elsewhere.status).toBe(403);
});

it('private pull images require an owner session and reject cross-origin reads before resolution', async () => {
  const f = await start();

  const readImage = spyOn(f.app.panels.github, 'readImage').mockResolvedValue({
    bytes: new Uint8Array([1, 2, 3]).buffer,
    type: 'image/png',
  });

  const path =
    '/api/github/pulls/example/site/4/image?source=https%3A%2F%2Fuser-images.githubusercontent.com%2F123%2F456-screen.png';

  expect((await f.request(path)).status).toBe(401);
  expect(readImage).not.toHaveBeenCalled();

  const { cookie } = await f.login();

  expect((await f.request(path, { headers: { cookie, origin: 'https://evil.test' } })).status).toBe(
    403,
  );
  expect(
    (await f.request(path, { headers: { cookie, 'sec-fetch-site': 'cross-site' } })).status,
  ).toBe(403);
  expect(readImage).not.toHaveBeenCalled();

  const response = await f.request(path, { headers: { cookie } });

  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(readImage.mock.calls[0]?.slice(0, 3)).toEqual([
    'example/site',
    4,
    'https://user-images.githubusercontent.com/123/456-screen.png',
  ]);
});

it('Send now requires owner authentication, same origin and a pending message ID', async () => {
  const f = await start();
  const sendNow = spyOn(f.app.conversations, 'sendNow').mockResolvedValue(undefined);
  const path = '/api/tickets/PROJ-1/send-now';
  const request = { method: 'POST', body: JSON.stringify({ id: '123' }) };

  expect((await f.request(path, request)).status).toBe(401);

  const { cookie } = await f.login();

  expect(
    (await f.request(path, { ...request, headers: { cookie, origin: 'https://evil.test' } }))
      .status,
  ).toBe(403);
  expect(
    (
      await f.request(path, {
        ...request,
        headers: { cookie },
        body: JSON.stringify({ id: 'invalid' }),
      })
    ).status,
  ).toBe(400);
  expect(sendNow).not.toHaveBeenCalled();
  expect((await f.request(path, { ...request, headers: { cookie } })).status).toBe(200);
  expect(sendNow).toHaveBeenCalledWith('PROJ-1', '123');
});

it('Send all now validates the selected IDs behind the same owner boundary', async () => {
  const f = await start();
  const send = spyOn(f.app.conversations, 'sendAllNow').mockResolvedValue(undefined);
  const path = '/api/tickets/PROJ-1/send-all-now';
  const request = { method: 'POST', body: JSON.stringify({ ids: ['123', '456'] }) };

  expect((await f.request(path, request)).status).toBe(401);

  const { cookie } = await f.login();

  expect(
    (await f.request(path, { ...request, headers: { cookie, origin: 'https://evil.test' } }))
      .status,
  ).toBe(403);

  for (const ids of [[], ['123'], ['123', 'invalid']]) {
    expect(
      (await f.request(path, { ...request, headers: { cookie }, body: JSON.stringify({ ids }) }))
        .status,
    ).toBe(400);
  }

  expect(send).not.toHaveBeenCalled();
  expect((await f.request(path, { ...request, headers: { cookie } })).status).toBe(200);
  expect(send).toHaveBeenCalledWith('PROJ-1', ['123', '456']);
});

it('adds projects and looks in directories for repositories only for the signed-in owner', async () => {
  const f = await start();
  const add = spyOn(f.app.projects, 'addProjects').mockResolvedValue({ ok: true });
  const find = spyOn(f.app.projects, 'findRepositories').mockResolvedValue([]);
  const look = `/api/projects/repositories?folder=${encodeURIComponent('~/development')}`;
  const adding = { method: 'POST', body: JSON.stringify({ paths: ['/work/site'] }) };

  expect((await f.request(look)).status).toBe(401);
  expect((await f.request('/api/projects', adding)).status).toBe(401);

  const { cookie } = await f.login();
  const headers = { cookie };

  expect((await f.request(look, { headers: { cookie, origin: 'https://evil.test' } })).status).toBe(
    403,
  );
  expect(
    (
      await f.request('/api/projects', {
        ...adding,
        headers: { cookie, origin: 'https://evil.test' },
      })
    ).status,
  ).toBe(403);
  expect((await f.request('/api/projects/repositories', { headers })).status).toBe(400);

  for (const body of [{ path: '/work/site' }, { paths: [] }, { paths: [''] }]) {
    expect(
      (await f.request('/api/projects', { ...adding, headers, body: JSON.stringify(body) })).status,
    ).toBe(400);
  }

  expect(add).not.toHaveBeenCalled();
  expect(find).not.toHaveBeenCalled();
  expect((await f.request(look, { headers })).status).toBe(200);
  expect(find).toHaveBeenCalledWith({ folder: '~/development' });
  expect((await f.request('/api/projects', { ...adding, headers })).status).toBe(200);
  expect(add).toHaveBeenCalledWith({ paths: ['/work/site'] });
});

it('cancelling a pending message returns its text and images', async () => {
  const f = await start();

  const restored = {
    content: 'Edit this.',
    images: [{ data: 'aGVsbG8=', mimeType: 'image/png' as const }],
  };

  const withdraw = spyOn(f.app.conversations, 'withdraw').mockResolvedValue(restored);
  const { cookie } = await f.login();

  const response = await f.request('/api/tickets/PROJ-1/withdraw', {
    method: 'POST',
    headers: { cookie },
    body: JSON.stringify({ id: '123' }),
  });

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(restored);
  expect(withdraw).toHaveBeenCalledWith('PROJ-1', '123');
});

it('backend restart requires an owner session and same-origin POST', async () => {
  const f = await start();

  const restart = spyOn(f.app.link, 'restartBackend').mockResolvedValue({
    bootId: 'fixture',
    available: true,
    restarting: true,
  });

  const input = {
    method: 'POST',
    body: JSON.stringify({ url: 'https://fixture.example.test', bootId: 'fixture' }),
  };

  expect((await f.request('/api/link/restart', input)).status).toBe(401);

  const { cookie } = await f.login();

  expect(
    (
      await f.request('/api/link/restart', {
        ...input,
        headers: { cookie, origin: 'https://evil.example.test' },
      })
    ).status,
  ).toBe(403);
  expect(restart).not.toHaveBeenCalled();
  expect(
    (await f.request('/api/link/peer/backend', { ...input, headers: { cookie } })).status,
  ).toBe(401);
  expect((await f.request('/api/link/restart', { ...input, headers: { cookie } })).status).toBe(
    200,
  );
  expect(restart).toHaveBeenCalledTimes(1);
});

const streamReader = (response: Response) => {
  if (!response.body) throw new Error('Missing event stream.');

  return response.body.getReader();
};

it('requires a session to read linked activity and a peer key to share it', async () => {
  const f = await start();

  expect((await f.request('/api/link/now')).status).toBe(401);
  expect((await f.request('/api/link/now', { method: 'POST' })).status).toBe(401);

  const { cookie } = await f.login();
  const response = await f.request('/api/link/now', { headers: { cookie } });

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual([]);
});

type Fixture = Awaited<ReturnType<typeof start>>;

const createStoppedConversation = async ({ app }: Fixture) => {
  await app.jira.createTicket({
    key: 'PROJ-1234',
    summary: 'Export fixture',
    description: 'Scripted provider only.',
  });

  await settleChat(app, 'PROJ-1234');
  expect((await app.conversations.snapshot('PROJ-1234')).ticket.status).toBe('waiting');
  await app.conversations.stop('PROJ-1234');
};

const ticketId = async ({ app }: Fixture, key: string) => {
  const board = await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT);
  const id = board?.tickets[key];

  if (!id) throw new Error('Missing fixture ticket.');

  return id;
};

const deferDashboard = async ({ app }: Fixture) => {
  const dashboard = await app.dashboard();
  let finish: ((value: typeof dashboard) => void) | undefined;
  let snapshotStarted: (() => void) | undefined;

  const started = new Promise<void>((resolve) => {
    snapshotStarted = resolve;
  });

  const read = new Promise<typeof dashboard>((resolve) => {
    finish = resolve;
  });

  spyOn(app.sharedDashboard, 'read').mockImplementation(() => {
    snapshotStarted?.();

    return read;
  });

  return {
    started,
    finish: () => {
      if (!finish) throw new Error('Snapshot was not requested.');

      finish(dashboard);
    },
  };
};

const source = { key: 'PROJ-5011', summary: 'Fresh Jira summary', description: 'Source criteria' };

const assignedRefreshAndStartTests = () => {
  it('refreshes on request with auto intake off without changing the board or starting work', async () => {
    const reader = mock(async () => [source]);

    const { request, login, app } = await start({ jiraReader: reader });

    const before = await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT);

    expect(reader).not.toHaveBeenCalled();
    expect((await request('/api/jira/assigned')).status).toBe(401);
    expect(reader).not.toHaveBeenCalled();

    const { cookie } = await login();
    const response = await request('/api/jira/assigned', { headers: { Cookie: cookie } });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([{ key: source.key, summary: source.summary }]);
    expect(reader).toHaveBeenCalledTimes(1);
    expect(await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT)).toEqual(before);
    expect((await app.dashboard()).tickets).toEqual([]);
    expect(await app.harness.snapshot(JiraDoc, app.root.id, BACKGROUND_CONTEXT)).toEqual({
      baseline: false,
      seen: [],
      candidates: [{ key: source.key, summary: source.summary }],
    });
  });

  it('prevents an older out-of-order assigned refresh from overwriting a newer one', async () => {
    const first = Promise.withResolvers<CreateTicket[]>();
    const firstStarted = Promise.withResolvers<void>();
    let call = 0;

    const reader = mock(async () => {
      call += 1;

      if (call > 1) return [source];

      firstStarted.resolve();

      return first.promise;
    });

    const { request, login, app } = await start({ jiraReader: reader });
    const { cookie } = await login();
    const headers = { Cookie: cookie };
    const slow = request('/api/jira/assigned', { headers });

    await firstStarted.promise;

    const fast = await request('/api/jira/assigned', { headers });

    expect(fast.status).toBe(200);
    expect(await fast.json()).toEqual([{ key: source.key, summary: source.summary }]);

    first.resolve([]);

    const stale = await slow;

    expect(stale.status).toBe(200);
    expect(await stale.json()).toEqual([{ key: source.key, summary: source.summary }]);
    expect((await app.dashboard()).jira.candidates).toEqual([
      { key: source.key, summary: source.summary },
    ]);
  });

  it('syncs candidates with reconcileIssues after in-app writes, starts by key, and marks started issues', async () => {
    const site = 'https://jira.example';
    let assignee: { accountId: string; displayName: string } | null = null;
    let status = 'To Do';
    const searches: unknown[] = [];

    const payload = () => ({
      id: '42001',
      key: 'PROJ-42',
      fields: {
        summary: 'Moved inside Visor',
        description: 'Ready to build.',
        issuetype: { name: 'Story', subtask: false },
        status: { name: status, statusCategory: { key: 'indeterminate' } },
        priority: { name: 'Medium' },
        assignee,
        updated: '2026-12-03T10:00:00.000Z',
        labels: [],
        subtasks: [],
        comment: { comments: [] },
      },
      editmeta: { fields: {} },
    });

    const jiraRest = {
      site: async () => site,
      avatar: async () => ({ body: new ArrayBuffer(0), type: 'image/png' }),
      attachment: async () => ({ body: new ArrayBuffer(0), type: 'image/png' }),
      request: async (path: string, options: { method?: string; body?: unknown } = {}) => {
        if (path === '/myself') return { accountId: 'me', displayName: 'Owner' };

        if (path === '/issue/PROJ-42/assignee' && options.method === 'PUT') {
          assignee = { accountId: 'me', displayName: 'Owner' };

          return {};
        }

        if (path === '/issue/PROJ-42/transitions' && options.method === 'POST') {
          status = 'In Progress';

          return {};
        }

        if (path === '/search/jql') {
          searches.push(options.body);

          return {
            issues: assignee?.accountId === 'me' && status === 'In Progress' ? [payload()] : [],
          };
        }

        if (path.startsWith('/issue/PROJ-42?')) return payload();

        throw new Error(`Unexpected Jira path: ${path}`);
      },
    };

    const { request, login, app } = await start({ integrationCommands: { jiraRest } });
    const { cookie } = await login();
    const headers = { Cookie: cookie };

    const before = await (await request('/api/jira/issues/PROJ-42', { headers })).json();

    expect(before.started).toBeUndefined();

    expect(
      (
        await request('/api/jira/issues/PROJ-42/assignee', {
          method: 'POST',
          headers,
          body: JSON.stringify({ accountId: 'me' }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request('/api/jira/issues/PROJ-42/transitions', {
          method: 'POST',
          headers,
          body: JSON.stringify({ id: '21' }),
        })
      ).status,
    ).toBe(200);

    await eventually(async () => (await app.dashboard()).jira.candidates?.[0]?.key === 'PROJ-42');
    expect(searches.at(-1)).toMatchObject({ reconcileIssues: [42_001] });

    const searchCount = searches.length;
    const started = await request('/api/jira/PROJ-42/start', { method: 'POST', headers });

    expect(started.status).toBe(201);
    expect(searches).toHaveLength(searchCount);

    expect(
      (
        await request('/api/conversations/archive', {
          method: 'POST',
          headers,
          body: JSON.stringify({ key: 'PROJ-42', archived: true }),
        })
      ).status,
    ).toBe(200);

    const after = await (await request('/api/jira/issues/PROJ-42', { headers })).json();

    expect(after.started).toBe(true);
  });

  it("answers an empty list when the Jira CLI finds nothing in the board's building lanes", async () => {
    const directory = await mkdtemp(join(tmpdir(), 'visor-jira-cli-'));
    const jira = join(directory, 'jira');

    cleanups.push(() => rm(directory, { recursive: true, force: true }));
    await writeFile(
      jira,
      `#!/bin/sh\nprintf '\\n'\nprintf '\\033[0;31m✗\\033[0m No result found for given query in project "PROJ"\\n' >&2\nexit 1\n`,
      { mode: 0o755 },
    );

    const { request, login } = await start({
      jiraReader: mock(createInProgressReader(async () => DEFAULT_JIRA_BOARD, jira)),
    });

    const { cookie } = await login();
    const response = await request('/api/jira/assigned', { headers: { Cookie: cookie } });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  it('leaves out a ticket already started, archived or not, when refreshed', async () => {
    const reader = mock(async () => [source]);
    const { request, login } = await start({ jiraReader: reader });
    const { cookie } = await login();
    const headers = { Cookie: cookie };

    expect(
      (await request(`/api/jira/${source.key}/start`, { method: 'POST', headers })).status,
    ).toBe(201);
    expect(
      (
        await request('/api/conversations/archive', {
          method: 'POST',
          headers,
          body: JSON.stringify({ key: source.key, archived: true }),
        })
      ).status,
    ).toBe(200);

    const refreshed = await request('/api/jira/assigned', { headers });

    expect(refreshed.status).toBe(200);
    expect(await refreshed.json()).toEqual([]);
  });

  it('starts with automatic flags off, preserves source details, and repeats idempotently', async () => {
    const browse = `https://jira.example/browse/${source.key}`;

    const reader = mock(async () => {
      const ticket = { ...source };

      rememberJiraSource(ticket, { key: source.key, url: browse });

      return [ticket];
    });

    const fixture = await start({ jiraReader: reader });
    const { request, login, app } = fixture;

    const { cookie } = await login();
    const headers = { Cookie: cookie };
    const path = `/api/jira/${source.key}/start`;

    const first = await request(path, {
      method: 'POST',
      headers,
      body: JSON.stringify({ workspaceRuntime: 'vm' }),
    });

    expect(first.status).toBe(201);

    const ticket = await first.json();

    expect(ticket).toMatchObject({ ...source, workspaceRuntime: 'vm' });
    expect(
      await app.harness.snapshot(
        JiraSourceLinkDoc,
        await ticketId(fixture, source.key),
        BACKGROUND_CONTEXT,
      ),
    ).toEqual({ key: source.key, link: { state: 'available', url: browse } });

    const repeated = await request(path, { method: 'POST', headers });

    expect(repeated.status).toBe(201);
    expect(await repeated.json()).toMatchObject({
      conversationId: ticket.conversationId,
      workspaceRuntime: 'vm',
    });
    expect((await app.dashboard()).tickets).toHaveLength(1);
  });
};

it('rejects an invalid Jira workspace runtime before intake', async () => {
  const reader = mock(async () => [source]);
  const { request, login } = await start({ jiraReader: reader });
  const { cookie } = await login();

  const response = await request(`/api/jira/${source.key}/start`, {
    method: 'POST',
    headers: { Cookie: cookie },
    body: JSON.stringify({ workspaceRuntime: 'docker' }),
  });

  expect(response.status).toBe(400);
  expect(reader).not.toHaveBeenCalled();
});

const assignedStartRejectionTests = () => {
  it('rejects unauthenticated, cross-origin, forged, foreign, and revoked Starts before intake', async () => {
    const reader = mock(async () => [source]);
    const { request, login, app } = await start({ jiraReader: reader });
    const path = `/api/jira/${source.key}/start`;

    expect((await request(path, { method: 'POST' })).status).toBe(401);

    const { cookie } = await login();
    const headers = { Cookie: cookie };

    expect(
      (
        await request(path, {
          method: 'POST',
          headers: { ...headers, Origin: 'https://foreign.example' },
        })
      ).status,
    ).toBe(403);
    expect(
      (await request(path, { method: 'POST', headers, body: JSON.stringify(source) })).status,
    ).toBe(400);
    expect((await request('/api/jira/OTHER-123/start', { method: 'POST', headers })).status).toBe(
      400,
    );
    expect(
      (await request('/api/jira/PROJ-5011%20--all/start', { method: 'POST', headers })).status,
    ).toBe(404);
    expect(reader).not.toHaveBeenCalled();
    reader.mockResolvedValue([]);

    const revoked = await request(path, { method: 'POST', headers });

    expect(revoked.status).toBe(400);
    expect(await revoked.json()).toEqual({
      error: 'This ticket is no longer assigned to you in In Progress. Refresh assigned tickets.',
    });
    expect((await app.dashboard()).tickets).toEqual([]);
  });

  it('returns a safe actionable refresh failure and rejects incomplete candidate pages', async () => {
    const reader = mock(async (): Promise<CreateTicket[]> => {
      throw new Error('secret credential detail');
    });

    const { request, login } = await start({ jiraReader: reader });
    const { cookie } = await login();
    const headers = { Cookie: cookie };
    const failed = await request('/api/jira/assigned', { headers });

    expect(failed.status).toBe(503);
    expect(await failed.json()).toEqual({
      error:
        "The Jira CLI couldn't read your assigned tickets. Run `jira me` to check it can reach Jira.",
    });
    reader.mockResolvedValue(Array.from({ length: 100 }, () => source));
    expect((await request('/api/jira/assigned', { headers })).status).toBe(400);
  });
};

describe('manual assigned Jira HTTP actions', () => {
  assignedRefreshAndStartTests();
  assignedStartRejectionTests();
});

// oxlint-disable-next-line visor/comments -- the auth guard answers unknown paths like guarded ones
// An unknown /api path is refused the same way, so each route is also asked signed in, to show it's there.
const GUARDED: (readonly ['GET' | 'POST', string])[] = [
  ['GET', '/api/dashboard'],
  ['GET', '/api/events'],
  ['GET', '/api/settings'],
  [
    'GET',
    '/api/github/pulls/example/site/4/image?source=https://user-images.githubusercontent.com/123/456-screen.png',
  ],
  ['GET', '/api/models'],
  ['POST', '/api/model-favorites'],
  ['GET', '/api/model-visibility'],
  ['POST', '/api/model-visibility'],
  ['GET', '/api/needs'],
  ['GET', '/api/needs/events'],
  ['POST', '/api/voice/ask'],
  ['GET', '/api/beszel'],
  ['POST', '/api/beszel'],
  ['GET', '/api/servers'],
  ['GET', '/api/servers/abc123'],
  ['POST', '/api/tickets'],
  ['POST', '/api/tickets/PROJ-1/approve'],
  ['POST', '/api/tickets/PROJ-1/mode'],
  ['POST', '/api/tickets/PROJ-1/messages'],
  ['GET', '/api/tickets/PROJ-1/models'],
  ['POST', '/api/tickets/PROJ-1/settings'],
  ['POST', '/api/tickets/PROJ-1/model-favorites'],
  ['GET', '/api/tickets/PROJ-1/diff?scope=invalid'],
  ['POST', '/api/jira/PROJ-1/start'],
  ['GET', '/api/agent-definitions'],
  ['POST', '/api/capabilities/skill-slash-only'],
  ['GET', '/api/subagent-files'],
  ['POST', '/api/subagent-files'],
  ['POST', '/api/subagent-files/create'],
  ['POST', '/api/subagent-files/rename'],
  ['POST', '/api/subagent-files/remove'],
  ['POST', '/api/subagent-files/check'],
  ['GET', '/api/project-instructions?project=/unavailable'],
  ['POST', '/api/project-instructions'],
  ['GET', '/api/code/tree'],
  ['GET', '/api/code/editor-target'],
  ['GET', '/api/code/file'],
  ['POST', '/api/code/file'],
  ['POST', '/api/code/new'],
  ['POST', '/api/code/new-folder'],
  ['POST', '/api/code/duplicate'],
  ['POST', '/api/code/replace'],
  ['GET', '/api/code/image'],
  ['GET', '/api/code/head'],
  ['GET', '/api/code/blame'],
  ['GET', '/api/code/large-file'],
  ['POST', '/api/code/lint'],
  ['GET', '/api/code/editorconfig'],
];

const ownerAdmissionTests = () => {
  it('admits work only after explicit owner Start with automatic execution off', async () => {
    const { request, login, app } = await start();
    const { cookie } = await login();
    const headers = { Cookie: cookie };

    expect((await app.dashboard()).tickets).toEqual([]);

    const response = await request('/api/tickets', {
      method: 'POST',
      headers,
      body: JSON.stringify({ key: 'PROJ-1', summary: 'Explicit fixture Start', description: '' }),
    });

    expect(response.status).toBe(201);
    expect((await app.dashboard()).tickets).toHaveLength(1);
    expect((await app.harness.inspect(BACKGROUND_CONTEXT)).scheduling).toBe('running');
  });
  it('guards every route with the session, Host and Origin before the route answers', async () => {
    const offline = async (): Promise<never> => {
      throw new Error('Nothing answers in this test.');
    };

    const { request, login } = await start({
      integrationCommands: {
        gh: offline,
        github: offline,
        jiraRest: { request: offline, site: offline, avatar: offline, attachment: offline },
      },
    });

    expect(await (await request('/api/session')).json()).toEqual({
      authenticated: false,
      requiresAuth: true,
      owner: null,
      api: SERVER_API_LEVEL,
    });

    const { cookie } = await login();

    for (const [method, path] of GUARDED) {
      const send = (headers: Record<string, string> = {}) =>
        request(path, { method, headers, ...(method === 'POST' ? { body: '{}' } : {}) });

      const unsigned = await send();

      expect([method, path, unsigned.status]).toEqual([method, path, 401]);
      expect(unsigned.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(unsigned.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
      expect(unsigned.headers.get('Content-Security-Policy')).not.toContain(
        "'unsafe-inline'; style",
      );

      const foreigners: Record<string, string>[] = [
        { Origin: 'https://untrusted.example' },
        { Host: 'untrusted.example' },
      ];

      for (const foreign of foreigners) {
        const refused = await send({ Cookie: cookie, ...foreign });

        expect([method, path, refused.status]).toEqual([method, path, 403]);
      }

      const answered = await send({ Cookie: cookie });

      const missing =
        answered.status === 404 && (await answered.json()).error === 'Endpoint not found.';

      await answered.body?.cancel().catch(() => undefined);
      expect([method, path, missing]).toEqual([method, path, false]);
    }
  });
};

const piExportTests = () => {
  it('exports a stopped conversation through authenticated routes without executing or launching Visor', async () => {
    const fixture = await start();
    const { request, login, app } = fixture;
    const { cookie } = await login();
    const headers = { Cookie: cookie };

    await createStoppedConversation(fixture);

    const state = await app.conversations.snapshot('PROJ-1234');
    const path = '/api/tickets/PROJ-1234/pi-fork';

    expect((await request(path)).status).toBe(401);

    const prepare = await request(path, { headers });

    expect(prepare.status).toBe(200);

    const { checkpointId } = await prepare.json();

    const created = await request(path, {
      method: 'POST',
      headers,
      body: JSON.stringify({ requestId: 'fixture-pi-export-1', checkpointId }),
    });

    expect(created.status).toBe(200);

    const fork = await created.json();

    expect(fork.ticketKey).toBe('PROJ-1234');
    expect(fork.id).toMatch(/^[a-f0-9]{64}$/);

    const download = await request(`${path}/${fork.id}/session.jsonl`, { headers });

    expect(download.status).toBe(200);
    expect(download.headers.get('Content-Disposition')).toContain('attachment');
    expect(download.headers.get('Cache-Control')).toBe('no-store');
    expect(await download.text()).toContain('"type":"session"');

    const command = await request(`${path}/${fork.id}/command`, { headers });

    expect(command.status).toBe(200);
    expect(JSON.stringify(await command.json())).toContain('pi --session');
    expect(
      (await request(`/api/tickets/PROJ-9999/pi-fork/${fork.id}/session.jsonl`, { headers }))
        .status,
    ).toBe(404);
    expect((await app.conversations.snapshot('PROJ-1234')).ticket).toEqual(state.ticket);
    await request('/api/auth/sign-out', { method: 'POST', headers });
    expect((await request(`${path}/${fork.id}/session.jsonl`, { headers })).status).toBe(401);
  });
};

const ownerIdentityTests = () => {
  it('authenticates before reading profile authentication metadata', async () => {
    const { request, login, auth } = await start();
    const value = { passwordConfigured: true, localTrust: 'disabled', authSource: 'password' };
    const metadata = mock(async () => value);

    Object.assign(auth, { metadata });
    expect((await request('/api/auth/metadata')).status).toBe(401);
    expect(metadata).not.toHaveBeenCalled();

    const { cookie } = await login();
    const response = await request('/api/auth/metadata', { headers: { Cookie: cookie } });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ...value,
      passkeysAvailable: false,
      passkeyOrigins: [],
      publicOrigin: 'http://127.0.0.1:3141',
    });
  });

  it('returns only the named owner, never a token, hash, password, email, or auth secret', async () => {
    const { request, login, owner } = await start();
    const { cookie } = await login();

    expect(await (await request('/api/session', { headers: { Cookie: cookie } })).json()).toEqual({
      authenticated: true,
      requiresAuth: true,
      owner,
      api: SERVER_API_LEVEL,
    });

    const response = await request('/api/session', { headers: { Cookie: cookie } });

    expect(response.headers.get('Cache-Control')).toBe('no-store');

    const text = await response.text();

    for (const secret of ['password', 'token', 'email', 'secret']) {
      expect(text).not.toContain(secret);
    }
  });
};

const cookieAndEndpointTests = () => {
  it('uses HttpOnly Strict cookies, Secure on HTTPS, and DB-backed logout without stopping a run', async () => {
    const { request, login, app } = await start({
      env: { PUBLIC_ORIGIN: 'https://dashboard.example' },
    });

    const stop = spyOn(app.conversations, 'stop');
    const { response, cookie } = await login();

    expect(response.headers.get('set-cookie')).toContain('HttpOnly');
    expect(response.headers.get('set-cookie')).toContain('SameSite=Strict');
    expect(response.headers.get('set-cookie')).toContain('Secure');

    const headers = { Cookie: cookie };

    expect((await request('/api/dashboard', { headers })).status).toBe(200);

    const logout = await request('/api/auth/sign-out', { method: 'POST', headers });

    expect(logout.status).toBe(200);
    expect(logout.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(logout.headers.get('set-cookie')).toContain('Secure');
    expect((await request('/api/dashboard', { headers })).status).toBe(401);
    expect(stop).not.toHaveBeenCalled();
  });

  it('does not expose signup or account control', async () => {
    const { request } = await start();

    for (const path of [
      '/api/auth/sign-up/email',
      '/api/auth/update-user',
      '/api/auth/sign-in/email',
    ]) {
      expect((await request(path, { method: 'POST', body: '{}' })).status).toBe(404);
    }
  });
};

const originTests = () => {
  it('rejects rebinding, cross-origin, opaque origin, and missing-origin mutations before auth', async () => {
    const { request, config, credentials } = await start();

    const untrusted: Record<string, string>[] = [
      { Host: 'untrusted.example', 'X-Forwarded-Host': new URL(config.origin).host },
      { Origin: 'https://untrusted.example' },
      { Origin: 'null' },
      { 'Sec-Fetch-Site': 'cross-site' },
    ];

    for (const headers of untrusted) {
      expect(
        (
          await request('/api/auth/sign-in', {
            method: 'POST',
            headers,
            body: JSON.stringify(credentials),
          })
        ).status,
      ).toBe(403);
    }

    const headers = new Headers({ Host: new URL(config.origin).host });

    expect(
      rejectUntrustedRequest(new Request(config.origin, { method: 'POST', headers }), config)
        ?.status,
    ).toBe(403);

    // Chromium writes from a no-referrer page with Origin: null; only its own same-origin mark
    // lets that through.
    const write = (site: string) =>
      rejectUntrustedRequest(
        new Request(config.origin, {
          method: 'POST',
          headers: { Host: new URL(config.origin).host, Origin: 'null', 'Sec-Fetch-Site': site },
        }),
        config,
      );

    expect(write('same-origin')).toBeUndefined();
    expect(write('cross-site')?.status).toBe(403);
    expect(write('same-site')?.status).toBe(403);
    expect(write('none')?.status).toBe(403);
  });
};

const apiOriginTests = () => {
  it('checks Host and Origin itself, so only keyed servers write without an Origin', async () => {
    const { api, config } = await start();

    const send = (path: string, headers: Record<string, string> = {}, method = 'POST') =>
      api.fetch(
        new Request(`${config.origin}${path}`, {
          method,
          headers: { host: new URL(config.origin).host, ...headers },
          ...(method === 'POST' ? { body: '{}' } : {}),
        }),
      );

    expect((await send(LINK_SYNC_PATH)).status).toBe(401);
    expect((await send(HOME_ASSISTANT_VOICE_PATH)).status).toBe(401);
    expect((await send('/api/auth/sign-in')).status).toBe(403);
    expect((await send('/api/settings')).status).toBe(403);
    expect((await send(LINK_SYNC_PATH, {}, 'PUT')).status).toBe(403);

    const elsewhere: Record<string, string>[] = [
      { host: 'untrusted.example' },
      { 'sec-fetch-site': 'cross-site' },
    ];

    for (const headers of [
      ...elsewhere,
      { origin: 'https://untrusted.example' },
      { origin: 'null' },
    ]) {
      expect((await send(LINK_SYNC_PATH, headers)).status).toBe(403);
    }

    for (const headers of elsewhere) {
      expect((await send(LINKED_SIGN_IN_PATH, headers, 'GET')).status).toBe(403);
    }
  });
};

const loginRateLimitTests = () => {
  it('limits login attempts using only transport addresses, not spoofed proxy headers', async () => {
    const { request, credentials } = await start();

    for (let count = 0; count < 10; count++) {
      expect(
        (
          await request(
            '/api/auth/sign-in',
            {
              method: 'POST',
              headers: { 'X-Forwarded-For': `127.1.1.${count}` },
              body: JSON.stringify({ ...credentials, password: 'wrong' }),
            },
            '127.0.0.1',
          )
        ).status,
      ).toBe(401);
    }

    const correct = { method: 'POST', body: JSON.stringify(credentials) };

    expect((await request('/api/auth/sign-in', correct, '127.0.0.1')).status).toBe(429);
    expect((await request('/api/auth/sign-in', correct, '127.0.0.2')).status).toBe(200);
    spyOn(Date, 'now').mockReturnValue(Date.now() + 60_001);
    expect((await request('/api/auth/sign-in', correct, '127.0.0.1')).status).toBe(200);
  });
};

const proxyRateLimitTests = () => {
  it("counts the LAN proxy's clients apart, and signing in clears a client's count", async () => {
    const { request, credentials } = await start();

    const attempt = (client: string, password: string, address = '127.0.0.1') =>
      request(
        '/api/auth/sign-in',
        {
          method: 'POST',
          headers: sharingClientHeader(client),
          body: JSON.stringify({ ...credentials, password }),
        },
        address,
      );

    for (let count = 0; count < 9; count++) await attempt('10.0.5.40', 'wrong');

    expect((await attempt('10.0.5.40', credentials.password)).status).toBe(200);

    for (let count = 0; count < 10; count++) await attempt('10.0.5.40', 'wrong');

    expect((await attempt('10.0.5.40', credentials.password)).status).toBe(429);
    expect((await attempt('10.0.5.41', credentials.password)).status).toBe(200);
    expect((await attempt('10.0.5.42', 'wrong', '10.0.5.40')).status).toBe(429);

    // A program on this machine sending its own name, without the proxy's secret, is just loopback.
    const unsigned = (client: string) =>
      request(
        '/api/auth/sign-in',
        {
          method: 'POST',
          headers: { 'x-visor-client': client },
          body: JSON.stringify({ ...credentials, password: 'wrong' }),
        },
        '127.0.0.1',
      );

    for (let count = 0; count < 10; count++) await unsigned(`10.0.0.${count}`);

    expect((await unsigned('10.0.0.99')).status).toBe(429);
  });
};

const inputAndExpiryTests = () => {
  it('bounds streamed JSON by actual bytes and rejects malformed/forged auth input without echoing secrets', async () => {
    const { request, credentials } = await start();

    for (const input of [
      '[1]',
      'null',
      '"password"',
      '{private-password-malformed',
      '{}',
      JSON.stringify({ ...credentials, userId: 'forged' }),
    ]) {
      const response = await request('/api/auth/sign-in', { method: 'POST', body: input });

      expect(response.status).toBe(400);
      expect(await response.text()).not.toContain('private-password-malformed');
    }

    const output = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(32_769));
        controller.enqueue(new Uint8Array(32_769));
        controller.close();
      },
    });

    const response = await request('/api/auth/sign-in', { method: 'POST', body: output });

    expect(await response.json()).toEqual({
      code: 'invalid-request',
      error: 'Request is too large.',
    });
  });

  it('expires sessions from authoritative database state', async () => {
    const { request, login, expire } = await start();
    const { cookie } = await login();

    expire();
    expect((await request('/api/dashboard', { headers: { Cookie: cookie } })).status).toBe(401);
  });
};

const ownerMessageTests = () => {
  it("takes a signed-in owner's message, whatever identity the client claims", async () => {
    const { request, login, app } = await start();

    await app.jira.createTicket({ key: 'PROJ-1', summary: 'Fixture', description: '' });

    const { cookie } = await login();

    const response = await request('/api/tickets/PROJ-1/messages', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: JSON.stringify({
        content: 'Hello',
        whenBusy: 'followUp',
        requestId: 'auth-fixture-message',
        userId: 'forged',
      }),
    });

    expect(response.status).toBe(202);

    const board = await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT);
    const id = board?.tickets['PROJ-1'];

    if (!id) throw new Error('Missing fixture ticket.');

    const submission = await app.harness.commit(
      (tx) => tx.submissionByRequest(id, 'auth-fixture-message'),
      BACKGROUND_CONTEXT,
    );

    expect(submission).toBeDefined();
  });
};

const settingsTests = () => {
  it('saves versioned public settings without changing active runtime scope or returning secrets', async () => {
    const { request, login, config } = await start();
    const { cookie } = await login();
    const headers = { Cookie: cookie };
    const initial = await (await request('/api/settings', { headers })).json();

    const value = {
      revision: initial.revision,
      settings: { ...initial.settings, port: 4401, origin: 'http://127.0.0.1:4401' },
    };

    const response = await request('/api/settings', {
      method: 'PUT',
      headers,
      body: JSON.stringify(value),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      revision: 2,
      activeRevision: 1,
      restartRequired: true,
    });
    expect(config.port).toBe(3141);
    expect(
      (await request('/api/settings', { method: 'PUT', headers, body: JSON.stringify(value) }))
        .status,
    ).toBe(400);

    const text = await (await request('/api/settings', { headers })).text();

    for (const field of ['password', 'betterAuth', 'token', 'database']) {
      expect(text).not.toContain(field);
    }
  });
};

it("a skill's slash-only switch writes the skill in the Skills directory set in Settings", async () => {
  const { request, login } = await start();
  const root = await mkdtemp(join(tmpdir(), 'visor-skills-api-'));
  const skill = join(root, 'docs-cli', 'SKILL.md');

  cleanups.push(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'docs-cli'));
  await writeFile(skill, '---\nname: docs-cli\ndescription: Use it.\n---\n\n# docs-cli\n');

  const { cookie } = await login();
  const headers = { Cookie: cookie };
  const { revision, settings } = await (await request('/api/settings', { headers })).json();

  await request('/api/settings', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ revision, settings: { ...settings, skillsRoot: root } }),
  });

  const send = (body: object) =>
    request('/api/capabilities/skill-slash-only', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

  const changed = await send({ name: 'docs-cli', slashOnly: true });

  expect(changed.status).toBe(200);
  expect((await changed.json()).skills).toMatchObject([{ name: 'docs-cli', manualOnly: true }]);
  expect(await readFile(skill, 'utf8')).toContain('disable-model-invocation: true');
  expect((await send({ name: 'missing', slashOnly: true })).status).toBe(404);
  expect((await send({ name: 'docs-cli' })).status).toBe(400);
});

describe('single-owner HTTP boundary', () => {
  ownerAdmissionTests();
  piExportTests();
  ownerIdentityTests();
  cookieAndEndpointTests();
  originTests();
  apiOriginTests();
  loginRateLimitTests();
  proxyRateLimitTests();
  inputAndExpiryTests();
  ownerMessageTests();
  settingsTests();
});

const lateJoinStream = async () => {
  const fixture = await start();
  const { request, login, app } = fixture;

  await app.jira.createTicket({ key: 'PROJ-2', summary: 'Snapshot', description: 'Demo only' });
  await app.conversations.stop('PROJ-2');

  const id = await ticketId(fixture, 'PROJ-2');

  await app.harness.commit(async (tx) => {
    for (let index = 0; index < 90; index++) {
      await tx.appendEntry(UserEntry, id, {
        model: [{ role: 'user', content: 'é'.repeat(8000), timestamp: index }],
      });
    }
  }, BACKGROUND_CONTEXT);

  const { cookie } = await login();
  const headers = { Cookie: cookie };
  const snapshot = await (await request('/api/tickets/PROJ-2', { headers })).text();
  const controller = new AbortController();

  expect(new TextEncoder().encode(snapshot).byteLength).toBeGreaterThan(1024 * 1024);

  const response = await request('/api/tickets/PROJ-2/events', {
    headers: { Cookie: cookie },
    signal: controller.signal,
  });

  expect(response.headers.get('Content-Type')).toBe('text/event-stream');

  const reader = streamReader(response);

  expect(new TextDecoder().decode((await reader.read()).value)).toBe(
    `event: snapshot\ndata: {"revision":0,"value":${snapshot}}\n\n`,
  );

  await app.harness.commit(async (tx) => {
    await tx.appendEntry(UserEntry, id, {
      model: [{ role: 'user', content: 'Committed update', timestamp: 91 }],
    });
  }, BACKGROUND_CONTEXT);

  let update = '';

  for (let count = 0; count < 3; count++) {
    const next = await reader.read();

    expect(next.done).toBe(false);
    update = new TextDecoder().decode(next.value);

    if (update.includes('Committed update')) break;
  }

  expect(update).toStartWith('event: patch\n');
  expect(update).toContain('Committed update');
  expect(new TextEncoder().encode(update).byteLength).toBeLessThan(64 * 1024);
  controller.abort();
  expect((await reader.read()).done).toBe(true);
};

const streamAuthorizationTests = () => {
  it('closes active streams immediately on logout', async () => {
    const { request, login } = await start();
    const { cookie } = await login();
    const headers = { Cookie: cookie };
    const reader = streamReader(await request('/api/events', { headers }));

    await reader.read();
    await request('/api/auth/sign-out', { method: 'POST', headers });
    expect((await reader.read()).done).toBe(true);
  });

  it('closes a stream at its first check a moment after its session expires', async () => {
    const { request, login, expire } = await start();
    const { cookie } = await login();

    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });

    const reader = streamReader(await request('/api/events', { headers: { Cookie: cookie } }));

    await reader.read();
    expire();
    vi.advanceTimersByTime(SSE_PING_MS);

    let done = false;

    for (let index = 0; index < 4 && !done; index++) done = Boolean((await reader.read()).done);

    expect(done).toBe(true);
  });

  it("leaves the owner's streams open when someone signed out signs out", async () => {
    const { request, login, app } = await start();
    const { cookie } = await login();
    const reader = streamReader(await request('/api/events', { headers: { Cookie: cookie } }));

    await reader.read();
    expect((await request('/api/auth/sign-out', { method: 'POST' })).status).toBe(200);

    await app.root.commit(async (tx) => {
      (await tx.doc(JiraDoc, app.root.id)).lastPoll = new Date().toISOString();
    }, BACKGROUND_CONTEXT);

    const next = await reader.read();

    expect(next.done).toBe(false);
    expect(new TextDecoder().decode(next.value)).toStartWith('event: dashboard\n');
    await reader.cancel();
  });

  it('rechecks authorization after an asynchronous snapshot and supports cancellation', async () => {
    const fixture = await start();
    const { request, login } = fixture;
    const snapshot = await deferDashboard(fixture);
    const { cookie } = await login();
    const headers = { Cookie: cookie };
    const reader = streamReader(await request('/api/events', { headers }));

    await snapshot.started;
    await request('/api/auth/sign-out', { method: 'POST', headers });
    snapshot.finish();
    expect((await reader.read()).done).toBe(true);

    const next = await login();

    const canceled = streamReader(
      await request('/api/events', { headers: { Cookie: next.cookie } }),
    );

    await canceled.cancel();
    expect((await canceled.read()).done).toBe(true);
  });
};

const holdDashboard = async ({ app, auth }: Fixture) => {
  const appearance = await app.settings.appearance.read();
  const session = auth.session.bind(auth);
  const checks: Promise<unknown>[] = [];
  const reading = Promise.withResolvers<void>();
  let release: (() => void) | undefined;

  const held = new Promise<void>((resolve) => {
    release = resolve;
  });

  spyOn(auth, 'session').mockImplementation((...args) => {
    const check = session(...args);

    checks.push(check);

    return check;
  });

  const readDashboard = spyOn(app.settings.appearance, 'read').mockImplementation(async () => {
    reading.resolve();
    await held;

    return appearance;
  });

  return { readDashboard, checks, reading: reading.promise, release: () => release?.() };
};

const sharedDashboardTests = () => {
  it('shares one dashboard read between windows reading at the same commit', async () => {
    const fixture = await start();
    const { request, login } = fixture;
    const { cookie } = await login();
    const headers = { Cookie: cookie };
    const { readDashboard, checks, reading, release } = await holdDashboard(fixture);
    const first = streamReader(await request('/api/events', { headers }));

    await reading;
    expect(readDashboard).toHaveBeenCalledTimes(1);

    const second = streamReader(await request('/api/events', { headers }));

    await Promise.all(checks);
    // oxlint-disable-next-line visor/test-sleeps -- The second stream joins the shared read a few promise turns after its session check, and nothing reports when it has.
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    release();

    const decoder = new TextDecoder();

    expect(decoder.decode((await first.read()).value)).toStartWith('event: dashboard\n');
    expect(decoder.decode((await second.read()).value)).toStartWith('event: dashboard\n');
    expect(readDashboard).toHaveBeenCalledTimes(1);
    await first.cancel();
    await second.cancel();
  });
};

const settledTickets = async (fixture: Fixture, keys: string[]) => {
  const { app } = fixture;
  const ids: Awaited<ReturnType<typeof ticketId>>[] = [];

  for (const key of keys) {
    await app.jira.createTicket({ key, summary: key, description: '' });

    const id = await ticketId(fixture, key);

    await (await app.harness.conversation(id, BACKGROUND_CONTEXT))?.waitForIdle(BACKGROUND_CONTEXT);
    await app.conversations.snapshot(key);
    ids.push(id);
  }

  return ids;
};

const conversationStreamTests = () => {
  it("answers a missing conversation's stream with 404 without reading it", async () => {
    const { request, login, app } = await start();
    const { cookie } = await login();
    const readSnapshot = spyOn(app.conversations, 'snapshot');

    expect(
      (await request('/api/tickets/PROJ-404/events', { headers: { Cookie: cookie } })).status,
    ).toBe(404);
    expect(readSnapshot.mock.calls.filter(([read]) => read === 'PROJ-404')).toEqual([]);
  });

  it("tells only a conversation's own stream when a Chrome tab's control starts or ends", async () => {
    const fixture = await start();
    const { request, login, app, config } = fixture;
    const { cookie } = await login();
    const headers = { Cookie: cookie };

    const [, otherId] = await settledTickets(fixture, ['PROJ-1', 'PROJ-2']);

    if (!otherId) throw new Error('Missing fixture ticket.');

    const decoder = new TextDecoder();
    const watched = streamReader(await request('/api/tickets/PROJ-1/events', { headers }));
    const other = streamReader(await request('/api/tickets/PROJ-2/events', { headers }));
    const next = async (reader: typeof watched) => decoder.decode((await reader.read()).value);
    const notice = 'event: browser-extension-control\ndata: {"key":"PROJ-1"}\n\n';

    expect(await next(watched)).toStartWith('event: snapshot\n');
    expect(await next(other)).toStartWith('event: snapshot\n');

    const { control } = app.browserExtension;

    const { grantId } = await control.grant(
      'pairing',
      { origin: config.origin, key: 'PROJ-1', approve: true },
      async () => true,
    );

    expect(await next(watched)).toBe(notice);
    control.revoke('pairing', grantId);
    expect(await next(watched)).toBe(notice);

    await app.harness.commit(async (tx) => {
      (await tx.doc(TodosDoc, otherId)).items = [
        { id: '1', subject: 'Other work', status: 'pending' },
      ];
    }, BACKGROUND_CONTEXT);

    const quiet = await next(other);

    expect(quiet).toStartWith('event: patch\n');
    expect(quiet).toContain('Other work');
    await watched.cancel();
    await other.cancel();
  });
};

const liveSnapshotTests = () => {
  it("sends a conversation's other changes as patches without its messages", async () => {
    const { request, login, app } = await start();
    const { cookie } = await login();

    await app.jira.createTicket({ key: 'PROJ-1', summary: 'Fixture', description: '' });

    const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[
      'PROJ-1'
    ];

    if (!id) throw new Error('Missing fixture ticket.');

    await (await app.harness.conversation(id, BACKGROUND_CONTEXT))?.waitForIdle(BACKGROUND_CONTEXT);

    const reader = streamReader(
      await request('/api/tickets/PROJ-1/events', { headers: { Cookie: cookie } }),
    );

    const decoder = new TextDecoder();
    const next = async () => decoder.decode((await reader.read()).value);

    expect(await next()).toStartWith('event: snapshot\n');

    await app.harness.commit(async (tx) => {
      (await tx.doc(TodosDoc, id)).items = [{ id: '1', subject: 'Check it', status: 'pending' }];
    }, BACKGROUND_CONTEXT);

    const patch = await next();

    expect(patch).toStartWith('event: patch\n');
    expect(patch).toContain('Check it');
    expect(patch).not.toContain('"append"');

    await app.chats.remove('PROJ-1');

    let ended = false;

    for (let attempt = 0; attempt < 20 && !ended; attempt++) ended = (await reader.read()).done;

    expect(ended).toBe(true);
  });
};

const rebuildStream = (reader: ReturnType<typeof streamReader>) => {
  const state: { value?: Record<string, unknown>; events: string[]; patches: string[] } = {
    events: [],
    patches: [],
  };

  const decoder = new TextDecoder();
  let buffer = '';

  const apply = (event: string, data: string) => {
    state.events.push(event);

    if (event === 'snapshot') state.value = JSON.parse(data).value;
    else if (event === 'patch' && state.value) {
      state.patches.push(data);
      state.value = applyPatch(state.value, JSON.parse(data), 'messages');
    }
  };

  const read = async () => {
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      buffer += decoder.decode(next.value, { stream: true });

      const events = buffer.split('\n\n');

      buffer = events.pop() ?? '';

      for (const block of events) {
        const lines = block.split('\n');
        const event = lines.find((line) => line.startsWith('event: '))?.slice(7) ?? 'message';
        const data = lines.find((line) => line.startsWith('data: '))?.slice(6);

        if (data) apply(event, data);
      }
    }
  };

  return { state, done: read().catch(() => {}) };
};

const PIXEL_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const rebuiltSnapshotTests = () => {
  it("rebuilds exactly the server's snapshot from the stream's patches", async () => {
    const fixture = await start();
    const { request, login, app } = fixture;
    const { cookie } = await login();
    const [id] = await settledTickets(fixture, ['PROJ-1']);

    if (!id) throw new Error('Missing fixture ticket.');

    const reader = streamReader(
      await request('/api/tickets/PROJ-1/events', { headers: { Cookie: cookie } }),
    );

    const { state, done } = rebuildStream(reader);

    const matches = async () => {
      const expected = await app.conversations.snapshot('PROJ-1');

      await eventually(() => Bun.deepEquals(state.value, expected));
    };

    await matches();

    const commit = async (change: Parameters<typeof app.harness.commit>[0]) => {
      const sent = state.events.length;

      await app.harness.commit(change, BACKGROUND_CONTEXT);
      await eventually(() => state.events.length > sent);
      await matches();
    };

    await commit(async (tx) => {
      await tx.appendEntry(UserEntry, id, {
        model: [{ role: 'user', content: 'First follow-up', timestamp: 1 }],
      });
    });

    await commit(async (tx) => {
      (await tx.doc(TodosDoc, id)).items = [{ id: '1', subject: 'Check it', status: 'pending' }];
    });

    await commit(async (tx) => {
      await tx.appendEntry(UserEntry, id, {
        model: [{ role: 'user', content: 'Second follow-up', timestamp: 2 }],
      });
      (await tx.doc(TodosDoc, id)).items = [];
    });

    expect(state.events[0]).toBe('snapshot');
    expect(state.events.slice(1)).not.toContain('snapshot');
    expect(state.events).toContain('patch');
    await reader.cancel();
    await done;
  });

  it('sends a running tool only its new output when the client asks, and rebuilds it for both', async () => {
    const fixture = await start();
    const { request, login, app } = fixture;
    const { cookie } = await login();
    const [id] = await settledTickets(fixture, ['PROJ-1']);

    if (!id) throw new Error('Missing fixture ticket.');

    const open = async (headers: Record<string, string>) => {
      const reader = streamReader(
        await request('/api/tickets/PROJ-1/events', { headers: { Cookie: cookie, ...headers } }),
      );

      return { reader, ...rebuildStream(reader) };
    };

    const streams = [await open({}), await open(PATCH_GROWTH_HEADERS)];

    const show = async (output: string) => {
      await app.harness.commit(async (tx) => {
        (await tx.doc(LiveDoc, id)).tools = [
          { taskId: durableId<TaskId>(1), callId: 'call', name: 'bash', status: 'running', output },
        ];
      }, BACKGROUND_CONTEXT);

      const expected = await app.conversations.snapshot('PROJ-1');

      for (const { state } of streams) {
        await eventually(() => Bun.deepEquals(state.value, expected));
      }
    };

    const output = 'ok the pricing card\n'.repeat(500);

    await show(output);
    await show(`${output.slice(100)}done\n`);

    const [whole, grown] = streams.map(({ state }) => state.patches.at(-1)?.length ?? 0);

    expect(whole).toBeGreaterThan(output.length);
    expect(grown).toBeLessThan(200);

    for (const { reader, done } of streams) {
      await reader.cancel();
      await done;
    }
  });

  it('keeps patching a chat past its first page as each new picture slides the page', async () => {
    const fixture = await start();
    const { request, login, app } = fixture;
    const { cookie } = await login();
    const [id] = await settledTickets(fixture, ['PROJ-1']);

    if (!id) throw new Error('Missing fixture ticket.');

    const picture = (text: string, timestamp: number) => ({
      model: [
        {
          role: 'user' as const,
          content: [
            { type: 'text' as const, text },
            { type: 'image' as const, mimeType: 'image/png', data: PIXEL_PNG },
          ],
          timestamp,
        },
      ],
    });

    await app.harness.commit(async (tx) => {
      for (let index = 0; index < TRANSCRIPT_PAGE + 5; index++) {
        await tx.appendEntry(UserEntry, id, picture(`Earlier ${index}`, index));
      }
    }, BACKGROUND_CONTEXT);

    const reader = streamReader(
      await request('/api/tickets/PROJ-1/events', { headers: { Cookie: cookie } }),
    );

    const { state, done } = rebuildStream(reader);

    const matches = async () =>
      eventually(async () =>
        Bun.deepEquals(state.value, await app.conversations.snapshot('PROJ-1')),
      );

    await matches();

    for (const index of [1, 2, 3]) {
      const sent = state.events.length;

      await app.harness.commit(
        (tx) => tx.appendEntry(UserEntry, id, picture(`Later ${index}`, 1000 + index)),
        BACKGROUND_CONTEXT,
      );
      await eventually(() => state.events.length > sent);
      await matches();
    }

    expect(state.events).toEqual(['snapshot', 'patch', 'patch', 'patch']);
    await reader.cancel();
    await done;
  });
};

const streamShutdownTests = () => {
  it('closes all streams on shutdown', async () => {
    const { request, login, api } = await start();
    const { cookie } = await login();

    const active = streamReader(await request('/api/events', { headers: { Cookie: cookie } }));

    await active.read();
    await api.close();
    expect((await active.read()).done).toBe(true);
    expect((await request('/api/dashboard', { headers: { Cookie: cookie } })).status).toBe(503);
  });
};

describe('session-bound event streams', () => {
  it(
    'supports late joining with snapshots over 1 MiB, committed updates, and abort',
    lateJoinStream,
  );
  streamAuthorizationTests();
  sharedDashboardTests();
  conversationStreamTests();
  liveSnapshotTests();
  rebuiltSnapshotTests();
  streamShutdownTests();
});

describe('linked instances over HTTP', () => {
  it('reaches instance-to-instance routes without an Origin, and keeps the owner routes signed in', async () => {
    const { api, config, request, login } = await start();

    const server = (path: string) =>
      api.fetch(
        new Request(`${config.origin}${path}`, {
          method: 'POST',
          headers: { host: new URL(config.origin).host, 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }),
      );

    expect((await server('/api/link/peer/sync')).status).toBe(401);
    expect((await server('/api/link/peer/claim')).status).toBe(401);
    expect((await server('/api/link/peer/accept')).status).toBe(403);
    expect((await server('/api/push/relay')).status).toBe(401);

    expect((await request('/api/link')).status).toBe(401);

    const approve = (headers: Record<string, string>) =>
      request('/api/link/pairing/approve', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'a'.repeat(32) }),
      });

    expect((await approve({})).status).toBe(401);

    const { cookie } = await login();

    expect(await (await approve({ Cookie: cookie })).json()).toMatchObject({
      error: 'That link request has ended.',
    });

    expect(await (await request('/api/link', { headers: { Cookie: cookie } })).json()).toEqual({
      linked: false,
    });

    const invite = await request('/api/link/invite', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin: 'http://pi.example.com' }),
    });

    expect(invite.status).toBe(400);
  });
});

it('lets another site load only the public icon, to see whether this instance answers', async () => {
  const config = { origin: 'https://pi.example.com' };

  const load = (path: string, dest: string) =>
    rejectUntrustedRequest(
      new Request(`${config.origin}${path}`, {
        headers: {
          Host: 'pi.example.com',
          'Sec-Fetch-Site': 'cross-site',
          'Sec-Fetch-Dest': dest,
        },
      }),
      config,
    );

  expect(load('/pwa/icon-192.png', 'image')).toBeUndefined();
  expect(load('/pwa/icon-192.png', 'document')?.status).toBe(403);
  expect(load('/api/projects/icon', 'image')?.status).toBe(403);
  expect(load('/', 'image')?.status).toBe(403);
});
