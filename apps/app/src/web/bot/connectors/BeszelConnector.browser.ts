import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';
import { Hono } from 'hono';

import { createDemoBeszel, DEMO_BESZEL } from '~/demo/beszel';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { createBeszelRoutes } from '~/server/beszel/route';
import { openBeszel } from '~/server/beszel/service';
import { createMemorySecretRows } from '~/server/database/secret-rows';

const UNSET: Record<string, unknown> = {
  '/api/discord': { tokenSet: false, connection: { state: 'off', text: 'Not set up' } },
  '/api/google': {
    credentialsSet: false,
    connection: { state: 'off', text: 'Not set up' },
    facts: [],
  },
  '/api/home-assistant': {
    fast: false,
    tokenSet: false,
    voiceKeySet: false,
    voicePe: { enabled: false, idle: 'off', brightness: 66 },
    connection: { state: 'off', text: 'Not set up' },
  },
  '/api/homepage': { keySet: false, connection: { state: 'off', text: 'Not set up' } },
  '/api/immich': { keySet: false, connection: { state: 'off', text: 'Not set up' }, facts: [] },
  '/api/vault': {
    secretSet: false,
    passwordSet: false,
    connection: { state: 'off', text: 'Not set up' },
    facts: [],
  },
};

const connectorsBackend = () => {
  const hub = createDemoBeszel();
  const beszel = openBeszel({ row: createMemorySecretRows()('beszel'), fetch: hub.fetch });
  const api = new Hono<ApiEnv>().basePath('/api').route('/', createBeszelRoutes(beszel));
  const sent: unknown[] = [];
  const answers: string[] = [];

  const handle = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname in UNSET && request.method === 'GET') return Response.json(UNSET[pathname]);

    if (!pathname.startsWith('/api/beszel')) return undefined;

    if (request.method === 'POST') sent.push(await request.clone().json());

    const response = await api.fetch(request);

    answers.push(await response.clone().text());

    return response;
  };

  return { handle, sent, answers, close: beszel.close };
};

test('Beszel connects in Connectors with an API token it never shows again, and disconnects', async ({
  page,
  openFixture,
}) => {
  const backend = connectorsBackend();

  await fakeBackend(page, backend.handle);
  await openFixture(new URL('./Connectors.fixture.tsx', import.meta.url));

  const beszel = page.getByRole('region', { name: 'Beszel' });
  const token = beszel.getByLabel('API token', { exact: true });

  await expect(beszel.getByText('Not set up')).toBeVisible();
  await beszel.getByRole('textbox', { name: 'Address' }).fill(DEMO_BESZEL.url);
  await token.fill(DEMO_BESZEL.token);
  await page.getByRole('button', { name: 'Save changes' }).click();

  await expect(beszel.getByText('Connected', { exact: true })).toBeVisible();
  await expect(beszel.getByText('5 systems')).toBeVisible();
  await expect(beszel.getByText(/^Token good until .*2100/)).toBeVisible();
  await expect(token).toHaveValue('');
  await expect(token).toHaveAttribute('placeholder', 'Saved. Paste a new one to replace it.');
  expect(backend.sent).toEqual([{ ...DEMO_BESZEL }]);
  expect(backend.answers.join('\n')).not.toContain(DEMO_BESZEL.token);

  await expect(beszel.getByRole('link', { name: 'Servers' })).toHaveAttribute('href', '/servers');

  await page
    .getByRole('region', { name: 'Beszel' })
    .getByRole('button', { name: 'Disconnect' })
    .click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('region', { name: 'Beszel' }).getByText('Not set up')).toBeVisible();
  expect(backend.sent.at(-1)).toEqual({ remove: true });
  backend.close();
});

test("Enter saves, and a token Beszel won't take says so in place, keeping what was typed", async ({
  page,
  openFixture,
}) => {
  const backend = connectorsBackend();

  await fakeBackend(page, backend.handle);
  await openFixture(new URL('./Connectors.fixture.tsx', import.meta.url));

  const beszel = page.getByRole('region', { name: 'Beszel' });

  await beszel.getByRole('textbox', { name: 'Address' }).fill(DEMO_BESZEL.url);
  await beszel.getByLabel('API token', { exact: true }).fill('not.a-token');
  await beszel.getByLabel('API token', { exact: true }).press('Enter');

  await expect(beszel.getByText("Can't reach it")).toBeVisible();
  await expect(beszel.getByText(/Beszel didn’t take the API token/)).toBeVisible();
  backend.close();
});

test('the API token field is as tall as the address beside it, like the bones it replaces', async ({
  page,
  openFixture,
}) => {
  const backend = connectorsBackend();

  await fakeBackend(page, backend.handle);
  await openFixture(new URL('./Connectors.fixture.tsx', import.meta.url));

  const beszel = page.getByRole('region', { name: 'Beszel' });

  const [address, token] = await Promise.all([
    beszel.getByRole('textbox', { name: 'Address' }).boundingBox(),
    beszel.locator('.password-input').boundingBox(),
  ]);

  if (!address || !token) throw new Error('The Beszel fields aren’t laid out.');

  expect(token.height).toBe(address.height);
  backend.close();
});
