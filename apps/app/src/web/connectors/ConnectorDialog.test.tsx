/** @vitest-environment happy-dom */
import { expect, it, mock } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { ConnectorId } from '@visor/shared/integrations/connector-words';
import type { DiscordSettingsView } from '@visor/shared/integrations/discord';
import { HomeAssistantUpdateSchema } from '@visor/shared/integrations/home-assistant';
import type { HomeAssistantSettingsView } from '@visor/shared/integrations/home-assistant';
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

import { ConnectorDialog } from './ConnectorDialog';
import { unsetConnector } from './connectors-unset.fixture';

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

const HOME_URL = 'http://homeassistant.local:8123';

const homeBackend = (saved: Partial<HomeAssistantSettingsView> = {}) => {
  let view: HomeAssistantSettingsView = {
    url: HOME_URL,
    fast: false,
    tokenSet: true,
    voiceKeySet: false,
    voicePe: { enabled: false, idle: 'off', brightness: 66 },
    connection: { state: 'on', text: 'Connected to Aperture', account: 'Aperture' },
    facts: ['Voice is off'],
    ...saved,
  };

  const sent: unknown[] = [];

  const handle = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/home-assistant/voice-key/remove') {
      view = { ...view, voiceKeySet: false };

      return Response.json(view);
    }

    if (pathname !== '/api/home-assistant') return unsetConnector(request);

    if (request.method === 'POST') {
      const update = z.parse(HomeAssistantUpdateSchema, await request.json());

      sent.push(update);
      view = { ...view, voicePe: update.voicePe ?? view.voicePe };
    }

    return Response.json(view);
  };

  return { handle, sent, saved: () => view };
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

const openConnector = async (
  connector: ConnectorId,
  handleRequest: (request: Request) => Promise<Response | undefined>,
) => {
  const closed = mock();

  const view = await renderWebComponent(
    <ConnectorDialog connector={connector} onClose={closed} />,
    { handleRequest },
  );

  return { ...view, closed, dialog: within(await screen.findByRole('dialog')) };
};

type Queries = ReturnType<typeof within>;

type User = Awaited<ReturnType<typeof renderWebComponent>>['user'];

const confirmDisconnect = async (user: User, dialog: Queries, name: string) => {
  await user.click(await dialog.findByRole('button', { name: 'Disconnect' }));

  const confirm = within(await screen.findByRole('alertdialog', { name: `Disconnect ${name}?` }));

  await user.click(confirm.getByRole('button', { name: 'Disconnect' }));
};

it('Beszel connects with an API token it never shows again, and disconnects', async () => {
  const backend = beszelBackend();
  const { user, dialog, closed } = await openConnector('beszel', backend.handle);

  await user.type(await dialog.findByRole('textbox', { name: 'Address' }), credentials.url);
  await user.type(dialog.getByLabelText('API token'), credentials.token);
  await user.click(dialog.getByRole('button', { name: 'Connect' }));

  await dialog.findByText('Connected');
  expect(dialog.getByText('5 systems')).toBeTruthy();
  expect(dialog.getByText(credentials.url)).toBeTruthy();
  expect(dialog.getByText(/^Saved, good until .*2100/)).toBeTruthy();
  expect(dialog.getByRole('link', { name: 'Open Beszel' }).getAttribute('href')).toBe(
    credentials.url,
  );
  expect(dialog.getByRole('link', { name: 'Servers' }).getAttribute('href')).toBe('/servers');
  expect(backend.sent).toEqual([{ ...credentials }]);
  expect(backend.answers.join('\n')).not.toContain(credentials.token);

  await confirmDisconnect(user, dialog, 'Beszel');
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(backend.sent.at(-1)).toEqual({ remove: true });
  backend.close();
});

it("Enter saves, and a token Beszel won't take says so with the fields still open", async () => {
  const backend = beszelBackend();
  const { user, dialog } = await openConnector('beszel', backend.handle);

  await user.type(await dialog.findByRole('textbox', { name: 'Address' }), credentials.url);
  await user.type(dialog.getByLabelText('API token'), 'not.a-token{Enter}');

  await dialog.findByText("Can't reach it");
  expect(dialog.getByRole('alert').textContent).toMatch(/Beszel didn’t take the API token/);

  const token = dialog.getByLabelText<HTMLInputElement>('API token');

  expect(token.value).toBe('');
  expect(token.placeholder).toBe('Saved. Paste a new one to replace it.');
  backend.close();
});

it('a new address asks for the key again, since the server drops the saved one there', async () => {
  const backend = immichBackend();
  const { user, dialog } = await openConnector('immich', backend.handle);

  await user.type(await dialog.findByRole('textbox', { name: 'Address' }), ` ${URL_SAVED} `);
  await user.type(dialog.getByLabelText('API key'), ` ${KEY} `);
  await user.click(dialog.getByRole('button', { name: 'Connect' }));
  await user.click(await dialog.findByRole('button', { name: 'Change' }));

  const address = dialog.getByRole('textbox', { name: 'Address' });

  await user.clear(address);
  await user.type(address, 'http://photos.local:2283');

  const save = dialog.getByRole<HTMLButtonElement>('button', { name: 'Save and reconnect' });

  expect(save.disabled).toBe(true);
  await user.type(dialog.getByLabelText('API key'), KEY);
  await user.click(save);

  await dialog.findByText('http://photos.local:2283');
  expect(backend.sent).toEqual([
    { url: URL_SAVED, key: KEY },
    { url: 'http://photos.local:2283', key: KEY },
  ]);
});

it('a connection that failed can be tried again as it is, or disconnected', async () => {
  const failed: DiscordSettingsView = {
    tokenSet: true,
    status: { connected: false, home: false, error: 'Discord closed the connection.' },
    connection: { state: 'error', text: "Didn't connect" },
    facts: [],
  };

  const sent: unknown[] = [];

  const { user, dialog, closed } = await openConnector('discord', async (request) => {
    if (new URL(request.url).pathname !== '/api/discord') return unsetConnector(request);

    if (request.method === 'POST') sent.push(await request.json());

    return Response.json(failed);
  });

  await user.click(await dialog.findByRole('button', { name: 'Save and reconnect' }));
  await waitFor(() => expect(sent).toEqual([{}]));

  await confirmDisconnect(user, dialog, 'Discord');
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(sent.at(-1)).toEqual({ removeToken: true });
});

it('the light ring and voice model save as they change, without the token', async () => {
  const backend = homeBackend();
  const { user, dialog } = await openConnector('home-assistant', backend.handle);

  await user.click(await dialog.findByRole('switch', { name: /^Voice PE light ring/ }));
  await user.click(await dialog.findByRole('radio', { name: 'Glow' }));

  await waitFor(() =>
    expect(backend.sent).toEqual([
      { url: HOME_URL, voicePe: { enabled: true, idle: 'off', brightness: 66 } },
      { url: HOME_URL, voicePe: { enabled: true, idle: 'glow', brightness: 66 } },
    ]),
  );
});

const DISCONNECTED = {
  tokenSet: false,
  connection: { state: 'off', text: 'Not set up' },
  facts: [],
} satisfies Partial<HomeAssistantSettingsView>;

it('voice still turns off once Home Assistant is disconnected', async () => {
  const backend = homeBackend({ ...DISCONNECTED, voiceKeySet: true });
  const { user, dialog } = await openConnector('home-assistant', backend.handle);

  await dialog.findByLabelText('Access token');
  await user.click(dialog.getByRole('switch', { name: /^Voice/ }));

  await waitFor(() => expect(backend.saved().voiceKeySet).toBe(false));
  expect(dialog.getByRole('switch', { name: /^Voice/ })).toBeTruthy();
});

it('voice set up without an address turns off too', async () => {
  const backend = homeBackend({ ...DISCONNECTED, url: undefined, voiceKeySet: true });
  const { user, dialog } = await openConnector('home-assistant', backend.handle);

  await user.click(await dialog.findByRole('switch', { name: /^Voice/ }));

  await waitFor(() => expect(backend.saved().voiceKeySet).toBe(false));
});
