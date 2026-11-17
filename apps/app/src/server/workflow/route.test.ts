import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { MemoryStorage } from '@earendil-works/pi-durable';
import { mentionInstances, messageIntent } from '@visor/shared/mentions';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';
import { type SendNote, withSendNote } from '@visor/shared/send-notes';

import { mountRoutes } from '@/lib/http/routes.fixture';
import { createApiHandler } from '@/server/api';
import { createAuthFixture } from '@/server/auth/auth.fixture';
import type { Application } from '@/server/runtime/application';
import { createFixtureModels, openFixtureApplication } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { WorkspaceDoc } from '@/server/workflow/documents';
import { createTicketRoutes } from '@/server/workflow/route';
import { createManagedCli } from '@/server/workspaces/managed-cli';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const phoneFixture = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-phone-route-'));
  const executable = join(directory, 'cli');

  const config = loadConfig({
    VISOR_DATABASE: join(directory, 'state.sqlite'),
    JIRA_WORKSPACE: directory,
  });

  const owner = await createAuthFixture(config.origin);
  const cli = createManagedCli(executable);

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    managedCli: () => cli,
  });

  const api = createApiHandler(app, config, owner.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await owner.close();
    await rm(directory, { recursive: true, force: true });
  });

  const reply = async (result: object) => {
    await Bun.write(
      executable,
      `#!/bin/sh\ncat > '${directory}/input'\necho '${JSON.stringify(result)}'\n`,
    );
    await chmod(executable, 0o755);
  };

  const request = (key: string, input: unknown, cookie?: string) =>
    api.fetch(
      new Request(`${config.origin}/api/tickets/${key}/phone`, {
        method: 'POST',
        headers: {
          Host: new URL(config.origin).host,
          Origin: config.origin,
          ...(cookie ? { Cookie: cookie } : {}),
        },
        body: JSON.stringify(input),
      }),
    );

  const signedIn = await api.fetch(
    new Request(`${config.origin}/api/auth/sign-in/username`, {
      method: 'POST',
      headers: { Host: new URL(config.origin).host, Origin: config.origin },
      body: JSON.stringify(owner.credentials),
    }),
  );

  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error('Expected a session cookie.');

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Phone fixture', description: '' });

  const id = await app.conversations.conversationId('PROJ-1');

  await app.harness.commit(async (tx) => {
    Object.assign(await tx.doc(WorkspaceDoc, id), {
      sourceRepo: directory,
      workspace: directory,
      branch: 'change',
      mode: 'host',
      services: ['web-client'],
    });
  }, BACKGROUND_CONTEXT);

  return { request, reply, cookie, directory };
};

test('phone validates its service, protects the action, and returns the updated snapshot', async () => {
  const { request, reply, cookie, directory } = await phoneFixture();

  for (const input of [
    {},
    { service: '' },
    { service: '../web-client' },
    { service: 12 },
    { service: 'a'.repeat(129) },
    { service: 'web-client', workspace: '/other' },
  ]) {
    expect((await request('PROJ-1', input, cookie)).status).toBe(400);
  }

  expect((await request('PROJ-1', { service: 'web-client' })).status).toBe(401);
  expect((await request('unknown', { service: 'web-client' }, cookie)).status).toBe(404);
  expect(await Bun.file(join(directory, 'input')).exists()).toBe(false);

  const phone = { service: 'web-client', port: 3100, urls: ['http://10.0.1.2:3100'] };

  await reply({ ok: true, result: phone });

  const response = await request('PROJ-1', { service: 'web-client' }, cookie);

  expect(response.status).toBe(200);
  expect((await response.json()).ticket.phone).toEqual([
    { service: phone.service, urls: phone.urls },
  ]);
  expect(await Bun.file(join(directory, 'input')).json()).toEqual({
    workspace: directory,
    service: 'web-client',
  });
});

test('phone preserves actionable managed errors as control errors', async () => {
  const { request, reply, cookie } = await phoneFixture();

  await reply({ ok: false, error: 'Start web-api first.' });

  const response = await request('PROJ-1', { service: 'web-client' }, cookie);

  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    code: 'managed-conflict',
    error: 'Start web-api first.',
  });
});

test("an agent's transcript answers 304 for the ETag the page already has", async () => {
  let transcript = { agent: { status: 'running' }, messages: ['hi'] };

  const routes = mountRoutes(
    '/api',
    createTicketRoutes(
      { conversations: { agentTranscript: async () => transcript } } as unknown as Application,
      () => new Response(),
    ),
  );

  const path = '/api/tickets/PROJ-1/agents/7';
  const first = await routes.request(path);
  const etag = first.headers.get('ETag') ?? '';

  expect(first.status).toBe(200);
  expect(etag).toStartWith('W/"');
  expect(first.headers.get('Cache-Control')).toBe('no-store');
  expect(await first.json()).toEqual(transcript);

  const ask = () => routes.request(path, { headers: { 'If-None-Match': etag } });
  const unchanged = await ask();

  expect(unchanged.status).toBe(304);
  expect(unchanged.body).toBeNull();
  expect(unchanged.headers.get('ETag')).toBe(etag);
  expect(unchanged.headers.get('Cache-Control')).toBe('no-store');

  transcript = { ...transcript, messages: ['hi', 'there'] };
  expect((await ask()).status).toBe(200);
});

test('model mentions keep their intent through the real application and shared delivery resolver', async () => {
  const app = await openFixtureApplication({
    config: loadConfig({ JIRA_WORKSPACE: tmpdir() }),
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  cleanups.push(() => app.close());

  const chat = await app.chats.createChat({ content: 'Hello', mode: 'folder' });

  const routes = mountRoutes(
    '/api',
    createTicketRoutes(app, () => new Response()),
  );

  const sources = {
    instances: mentionInstances(app.link.view()),
    models: (await app.models.modelsForTicket(chat.key)).models,
  };

  const send = async (content: string) => {
    const { switchTo, models, agents } = messageIntent(content, sources, 'off');

    return routes.request(`/api/tickets/${chat.key}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content,
        requestId: crypto.randomUUID(),
        agent: switchTo,
        mentions: { models, agents },
      }),
    });
  };

  expect((await send('@fixture/fixture:high review it')).status).toBe(202);

  const switched = await app.conversations.snapshot(chat.key);

  expect(switched.agent.thinkingLevel).toBe('high');
  expect(
    [...switched.messages, ...switched.pending].find(
      ({ text }) => text === '@fixture/fixture:high review it',
    )?.sendOutcome?.switched,
  ).toEqual({
    provider: 'fixture',
    modelId: 'fixture',
    thinkingLevel: 'high',
  });
  expect((await send('Use @fixture/fixture:low subagents')).status).toBe(202);

  const named = await app.conversations.snapshot(chat.key);

  expect(named.agent.thinkingLevel).toBe('high');
  expect(
    [...named.messages, ...named.pending].find(
      ({ text }) => text === 'Use @fixture/fixture:low subagents',
    )?.sendOutcome,
  ).toEqual({ ids: [] });
});

test('a leading model switches the conversation first; one in passing is only named', async () => {
  const calls: string[] = [];
  let refusedModel = false;

  const routes = mountRoutes(
    '/api',
    createTicketRoutes(
      {
        code: { file: async () => ({}) },
        models: {
          agentDefinitions: async () => [],
          updateSettings: async (
            key: string,
            settings: { modelId: string; thinkingLevel: string },
          ) => {
            if (settings.modelId === 'gone')
              throw new RequestError('invalid-request', 'Select an available registered model.');

            calls.push(`switch ${key} to ${settings.modelId}:${settings.thinkingLevel}`);
          },
          checkConversationModel: async () => {
            if (refusedModel)
              throw new WorkflowControlError(
                'unavailable',
                'GPT-6 Luna is unavailable: OpenAI refused it (subscription). Pick another model.',
              );
          },
        },
        conversations: {
          workflowMention: async () => ({}),
          message: async (
            key: string,
            content: string,
            _mode: string,
            _request: string,
            _images: unknown[],
            note: SendNote,
          ) => calls.push(`send ${key}: ${withSendNote(content, note)}`),
        },
        council: { mention: async () => ({}) },
        link: { view: () => ({ linked: false }) },
      } as unknown as Application,
      () => new Response(),
    ),
  );

  const send = (body: object) =>
    routes.request('/api/tickets/PROJ-1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId: 'request-1', ...body }),
    });

  const agent = { provider: 'anthropic', modelId: 'claude-opus-5-5', thinkingLevel: 'high' };

  const sonnet = {
    provider: 'anthropic',
    modelId: 'claude-sonnet-5-5',
    thinkingLevel: 'low',
    name: 'Claude Sonnet 5.5',
  };

  expect((await send({ content: '@anthropic/claude-opus-5-5:high review it', agent })).status).toBe(
    202,
  );
  expect(
    (
      await send({
        content: 'Use @anthropic/claude-sonnet-5-5:low subagents',
        mentions: { models: [sonnet], agents: [] },
      })
    ).status,
  ).toBe(202);

  // A model this instance can't use stops the message, and the composer shows why.
  const refused = await send({ content: '@x/gone go', agent: { ...agent, modelId: 'gone' } });

  expect(refused.status).toBe(400);
  expect(await refused.json()).toEqual({
    code: 'invalid-request',
    error: 'Select an available registered model.',
  });

  // A chat whose model its provider refused fails at once, with why, and nothing is sent.
  refusedModel = true;

  const unavailable = await send({ content: 'Still there?' });

  expect(unavailable.status).toBe(503);
  expect(await unavailable.json()).toEqual({
    code: 'unavailable',
    error: 'GPT-6 Luna is unavailable: OpenAI refused it (subscription). Pick another model.',
  });
  expect(calls).toEqual([
    'switch PROJ-1 to claude-opus-5-5:high',
    `send PROJ-1: @anthropic/claude-opus-5-5:high review it

Visor did this as the message was sent:
- [switch] Switched this conversation to anthropic/claude-opus-5-5:high, so this message gets its answer from that model.`,
    `send PROJ-1: Use @anthropic/claude-sonnet-5-5:low subagents

Visor did this as the message was sent:
- [model] @anthropic/claude-sonnet-5-5:low is Claude Sonnet 5.5 (provider anthropic, model claude-sonnet-5-5, low thinking). It's for what the owner asks it for, like subagents: pass model "anthropic/claude-sonnet-5-5:low" to delegate.`,
  ]);
});
