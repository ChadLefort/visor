import { afterEach, expect, it, mock, spyOn } from 'bun:test';
import { tmpdir } from 'node:os';

import { createModels } from '@earendil-works/pi-ai/models';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { Harness, MemoryStorage } from '@earendil-works/pi-durable';
import type { CreateTicket } from '@visor/shared/chats/ticket';
import { ticketExternalLinksSchema } from '@visor/shared/ci/view';
import * as z from 'zod/mini';

import { createAuthFixture } from '~/server/auth/auth.fixture';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { JIRA_LOGIN } from '~/server/jira/login.fixture';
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

const unasked = async () => {
  throw new Error('Nothing asks Jira here.');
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
    secrets: createMemorySecretRows({ jira: JIRA_LOGIN }),
    integrationCommands: {
      jiraRest: () => ({
        site: JIRA_LOGIN.url,
        request: unasked,
        avatar: unasked,
        attachment: unasked,
      }),
    },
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

it('links a ticket to the connected Jira site, never to a link its request supplied', async () => {
  const { app, request } = await start();

  await app.jira.createTicket({
    key: 'PROJ-1',
    summary: 'Forged source',
    description: '',
    jiraLink: { state: 'available', url: 'https://forged.invalid/browse/PROJ-1' },
  } as CreateTicket);
  expect((await request('/api/tickets/PROJ-1/links', {}, false)).status).toBe(401);

  const response = await request('/api/tickets/PROJ-1/links');

  expect(response.status).toBe(200);

  const links = z.parse(ticketExternalLinksSchema('PROJ-1'), await response.json());

  expect(links.jira).toEqual({
    state: 'available',
    url: `${JIRA_LOGIN.url}/browse/PROJ-1`,
  });
  expect(links.github.state).toBe('unavailable');
});
