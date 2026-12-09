/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { createRoute } from '@tanstack/react-router';
import { screen, waitFor, within } from '@testing-library/react';
import { ImmichUpdateSchema } from '@visor/shared/integrations/immich';
import type { ImmichSettingsView } from '@visor/shared/integrations/immich';
import { Hono } from 'hono';
import * as z from 'zod/mini';

import { createDemoBeszel } from '~/demo/beszel';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { createBeszelRoutes } from '~/server/beszel/route';
import { openBeszel } from '~/server/beszel/service';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { unsetConnector } from './connectors-unset.fixture';
import { ConnectorsPanel } from './ConnectorsPanel';

const { credentials } = createDemoBeszel();

const beszelBackend = () => {
  const hub = createDemoBeszel();
  const beszel = openBeszel({ row: createMemorySecretRows()('beszel'), fetch: hub.fetch });
  const api = new Hono<ApiEnv>().basePath('/api').route('/', createBeszelRoutes(beszel));
  const sent: unknown[] = [];
  const answers: string[] = [];

  const handle = async (request: Request) => {
    if (!new URL(request.url).pathname.startsWith('/api/beszel')) return unsetConnector(request);

    if (request.method === 'POST') sent.push(await request.clone().json());

    const response = await api.fetch(request);

    answers.push(await response.clone().text());

    return response;
  };

  return { handle, sent, answers, close: beszel.close };
};

const KEY = 'immich-api-key-0123456789abcdef';
const URL_SAVED = 'http://immich.local:2283';

const immichBackend = () => {
  const unset: ImmichSettingsView = {
    keySet: false,
    connection: { state: 'off', text: 'Not set up' },
    facts: [],
  };

  let view = unset;
  const sent: unknown[] = [];

  const handle = async (request: Request) => {
    if (new URL(request.url).pathname !== '/api/immich') return unsetConnector(request);

    if (request.method === 'POST') {
      const update = z.parse(ImmichUpdateSchema, await request.json());

      sent.push(update);
      view =
        'remove' in update
          ? unset
          : {
              url: update.url,
              keySet: true,
              status: { connected: true, albums: 3 },
              connection: { state: 'on', text: 'Connected' },
              facts: ['3 albums'],
            };
    }

    return Response.json(view);
  };

  return { handle, sent };
};

const openConnectors = (handleRequest: (request: Request) => Promise<Response | undefined>) =>
  renderWebComponent(<ConnectorsPanel />, {
    route: '/bot/connectors',
    routes: (root) => [
      createRoute({ getParentRoute: () => root, path: '/servers', component: () => null }),
    ],
    handleRequest,
  });

const region = async (name: string) => within(await screen.findByRole('region', { name }));

const save = () => screen.getByRole('button', { name: 'Save changes' });

it('Beszel connects with an API token it never shows again, and disconnects', async () => {
  const backend = beszelBackend();
  const { user } = await openConnectors(backend.handle);
  const beszel = await region('Beszel');
  const token = beszel.getByLabelText<HTMLInputElement>('API token');

  await beszel.findByText('Not set up');
  await user.type(beszel.getByRole('textbox', { name: 'Address' }), credentials.url);
  await user.type(token, credentials.token);
  await user.click(save());

  await beszel.findByText('Connected');
  await beszel.findByText('5 systems');
  expect(beszel.getByText(/^Token good until .*2100/)).toBeTruthy();
  expect(token.value).toBe('');
  expect(token.placeholder).toBe('Saved. Paste a new one to replace it.');
  expect(backend.sent).toEqual([{ ...credentials }]);
  expect(backend.answers.join('\n')).not.toContain(credentials.token);
  expect(beszel.getByRole('link', { name: 'Servers' }).getAttribute('href')).toBe('/servers');

  await user.click(beszel.getByRole('button', { name: 'Disconnect' }));
  await user.click(save());
  await beszel.findByText('Not set up');
  expect(backend.sent.at(-1)).toEqual({ remove: true });
  backend.close();
});

it("Enter saves, and a token Beszel won't take says so in place", async () => {
  const backend = beszelBackend();
  const { user } = await openConnectors(backend.handle);
  const beszel = await region('Beszel');

  await user.type(beszel.getByRole('textbox', { name: 'Address' }), credentials.url);
  await user.type(beszel.getByLabelText('API token'), 'not.a-token{Enter}');

  await beszel.findByText("Can't reach it");
  expect(beszel.getByText(/Beszel didn’t take the API token/)).toBeTruthy();
  backend.close();
});

it('Immich connects with an API key it never shows again, and disconnects', async () => {
  const backend = immichBackend();
  const { user } = await openConnectors(backend.handle);
  const immich = await region('Immich');
  const address = immich.getByRole('textbox', { name: 'Address' });
  const key = immich.getByLabelText<HTMLInputElement>('API key');

  await immich.findByText('Not set up');
  await user.type(address, ` ${URL_SAVED} `);
  await user.type(key, ` ${KEY} `);
  await user.click(save());

  await immich.findByText('Connected');
  await immich.findByText('3 albums');
  expect(key.value).toBe('');
  expect(key.placeholder).toBe('Saved. Paste a new one to replace it.');
  expect(backend.sent).toEqual([{ url: URL_SAVED, key: KEY }]);

  await user.clear(address);
  await user.type(address, 'http://photos.local:2283');
  await user.click(save());
  await waitFor(() => expect(backend.sent.at(-1)).toEqual({ url: 'http://photos.local:2283' }));

  await user.click(immich.getByRole('button', { name: 'Disconnect' }));
  expect(address.hasAttribute('disabled')).toBe(true);
  await user.click(save());
  await immich.findByText('Not set up');
  expect(backend.sent.at(-1)).toEqual({ remove: true });
});
