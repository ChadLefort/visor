import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { Hono } from 'hono';

import { failure, jsonVersions } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { createLocalFixture } from '~/server/auth/local.fixture';

import { createSettingsRepository } from './repository';
import type { SettingsRepository } from './repository';
import { createSettingsRoutes } from './route';
import { createSettingsFeature } from './runtime';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  mock.restore();

  for (const close of cleanups.splice(0).reverse()) await close();
});

const openRepository = async (store: Parameters<typeof createSettingsRepository>[0]) => {
  const repository = await createSettingsRepository(store);

  cleanups.push(async () => repository.close());

  return repository;
};

const actionsOver = (settings: SettingsRepository, sharing = false) =>
  createSettingsFeature(
    {
      settings,
      tools: { applySettings: () => {} },
      promptCache: { apply: () => {} },
      earlySummaries: { apply: () => {} },
      readSettings: async () => (await settings.read()).settings,
      sharing,
    },
    () => {},
    async (next) => next,
  );

it('saves a partial settings request with defaults and keeps new input validation strict', async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const repository = await openRepository(f.store);

  const app = new Hono<ApiEnv>()
    .onError(failure)
    .route('/api', createSettingsRoutes({ auth: f.auth, actions: actionsOver(repository) }));

  const send = (settings: unknown, revision = 1) =>
    app.request('/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ revision, settings }),
    });

  const response = await send({ workflowDefaultMode: 'auto' });

  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    revision: 2,
    settings: { workflowDefaultMode: 'auto', port: 3141 },
  });
  expect((await repository.read()).settings.workflowDefaultMode).toBe('auto');

  for (const settings of [null, [], { jiraIntervalMs: 1 }, { secret: 'private' }]) {
    expect((await send(settings, 2)).status).toBe(400);
  }

  expect((await send({}, 1.5)).status).toBe(400);
  expect((await repository.read()).revision).toBe(2);
});

it('answers an unchanged settings read with 304 to its tag, and a changed one in full', async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const repository = await openRepository(f.store);

  const app = new Hono<ApiEnv>()
    .onError(failure)
    .use(jsonVersions)
    .route('/api', createSettingsRoutes({ auth: f.auth, actions: actionsOver(repository) }));

  const read = (tag?: string) =>
    app.request('/api/settings', tag ? { headers: { 'If-None-Match': tag } } : {});

  const first = await read();
  const tag = first.headers.get('ETag') ?? '';

  expect(first.status).toBe(200);
  expect((await read(tag)).status).toBe(304);

  const { revision, settings } = await repository.read();

  await repository.update({ revision, settings: { ...settings, instanceName: 'Fixture Visor' } });

  const changed = await read(tag);

  expect(changed.status).toBe(200);
  expect(await changed.json()).toMatchObject({ settings: { instanceName: 'Fixture Visor' } });
});

it('clears existing optional overrides through empty strings in settings requests', async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const repository = await openRepository(f.store);
  const initial = await repository.read();

  let saved = await repository.update({
    revision: initial.revision,
    settings: {
      ...initial.settings,
      instanceName: 'Fixture Visor',
    },
  });

  const app = new Hono<ApiEnv>()
    .onError(failure)
    .route('/api', createSettingsRoutes({ auth: f.auth, actions: actionsOver(repository) }));

  expect(saved.settings.instanceName).toBe('Fixture Visor');

  const response = await app.request('/api/settings', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      revision: saved.revision,
      settings: { ...saved.settings, instanceName: '' },
    }),
  });

  expect(response.status).toBe(200);
  expect((await response.json()).settings).not.toHaveProperty('instanceName');

  const reopened = await openRepository(f.store);

  saved = await reopened.read();
  expect(saved.settings.instanceName).toBeUndefined();
});

it('requires https and a password for a network binding and preserves metadata failures as service failures', async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const repository = await openRepository(f.store);
  const saved = await repository.read();
  const update = mock(repository.update);

  const app = new Hono<ApiEnv>().onError(failure).route(
    '/api',
    createSettingsRoutes({
      auth: f.auth,
      actions: actionsOver({ ...repository, update }),
    }),
  );

  const send = (host: string, origin = saved.settings.origin) =>
    app.request('/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        revision: saved.revision,
        settings: { ...saved.settings, host, origin },
      }),
    });

  const plain = await send('0.0.0.0', 'http://192.0.2.10:4310');

  expect(plain.status).toBe(400);
  expect(await plain.json()).toMatchObject({ error: expect.stringContaining('https') });

  const refused = await send('0.0.0.0', 'https://visor.example.invalid');

  expect(refused.status).toBe(400);
  expect(await refused.json()).toMatchObject({
    error: 'Configure an owner password before enabling network access.',
  });
  expect(update).not.toHaveBeenCalled();
  spyOn(f.auth, 'metadata').mockRejectedValue(new Error('private metadata failure'));

  const unavailable = await send('127.0.0.1');

  expect(unavailable.status).toBe(500);
  expect(await unavailable.text()).not.toContain('password');
  expect(update).not.toHaveBeenCalled();
  expect((await repository.read()).revision).toBe(saved.revision);
});

it('says on every snapshot, read or saved, whether this backend can share on the network', async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const repository = await openRepository(f.store);

  const app = new Hono<ApiEnv>()
    .onError(failure)
    .route('/api', createSettingsRoutes({ auth: f.auth, actions: actionsOver(repository, true) }));

  const read = await (await app.request('/api/settings')).json();

  expect(read).toMatchObject({ revision: 1, sharing: true });

  const saved = await app.request('/api/settings', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ revision: 1, settings: { ...read.settings, instanceName: 'Lab' } }),
  });

  expect(await saved.json()).toMatchObject({ revision: 2, sharing: true });
});
