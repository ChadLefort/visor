import { afterEach, expect, it, mock, spyOn } from 'bun:test';
import { tmpdir } from 'node:os';

import { createModels } from '@earendil-works/pi-ai/models';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { Harness, MemoryStorage } from '@earendil-works/pi-durable';
import { ticketExternalLinksSchema } from '@visor/shared/ci/view';
import * as z from 'zod/mini';

import { createAuthFixture } from '~/server/auth/auth.fixture';
import { parseJiraIssueRecord } from '~/server/jira/jira';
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

const skipHarnessResume = () => {
  const open = Harness.open;

  spyOn(Harness, 'open').mockImplementation(async (storage, options, context) => {
    const harness = await open(storage, options, context);

    spyOn(harness, 'resume').mockImplementation(() => {});

    return harness;
  });
};

const start = async () => {
  const config = loadConfig({
    JIRA_WORKSPACE: tmpdir(),
    VISOR_PROVIDER: 'fixture-links',
    VISOR_MODEL: 'fixture',
  });

  const models = createModels();

  models.setProvider(
    fauxProvider({ provider: 'fixture-links', models: [{ id: 'fixture' }] }).provider,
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

  return { app, request };
};

it('persists only original parser-proven live Jira admission links through the real application', async () => {
  const { app, request } = await start();

  const source = parseJiraIssueRecord({
    key: 'PROJ-1',
    self: 'https://jira.fixture.invalid/rest/api/3/issue/1',
    fields: { summary: 'Fixture', description: '' },
  });

  await app.jira.createTicket(source);
  expect((await request('/api/tickets/PROJ-1/links', {}, false)).status).toBe(401);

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
