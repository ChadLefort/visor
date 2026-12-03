import { ImmichUpdateSchema } from '@visor/shared/integrations/immich';
import type { ImmichSettingsView } from '@visor/shared/integrations/immich';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';
import * as z from 'zod/mini';

const UNSET: Record<string, unknown> = {
  '/api/beszel': { tokenSet: false, connection: { state: 'off', text: 'Not set up' } },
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
  '/api/vault': {
    secretSet: false,
    passwordSet: false,
    connection: { state: 'off', text: 'Not set up' },
    facts: [],
  },
};

const KEY = 'immich-api-key-0123456789abcdef';
const URL_SAVED = 'http://immich.local:2283';

const immichBackend = () => {
  let view: ImmichSettingsView = {
    keySet: false,
    connection: { state: 'off', text: 'Not set up' },
    facts: [],
  };
  const sent: unknown[] = [];

  const handle = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname in UNSET && request.method === 'GET') return Response.json(UNSET[pathname]);

    if (pathname !== '/api/immich') return undefined;

    if (request.method === 'POST') {
      const update = z.parse(ImmichUpdateSchema, await request.json());

      sent.push(update);
      view =
        'remove' in update
          ? { keySet: false, connection: { state: 'off', text: 'Not set up' }, facts: [] }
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

test('Immich connects with an API key it never shows again, and disconnects', async ({
  page,
  openFixture,
}) => {
  const backend = immichBackend();

  await fakeBackend(page, backend.handle);
  await openFixture(new URL('./Connectors.fixture.tsx', import.meta.url));

  const immich = page.getByRole('region', { name: 'Immich' });
  const key = immich.getByLabel('API key', { exact: true });

  await expect(immich.getByText('Not set up')).toBeVisible();
  await immich.getByRole('textbox', { name: 'Address' }).fill(` ${URL_SAVED} `);
  await key.fill(` ${KEY} `);
  await page.getByRole('button', { name: 'Save changes' }).click();

  await expect(immich.getByText('Connected', { exact: true })).toBeVisible();
  await expect(immich.getByText('3 albums')).toBeVisible();
  await expect(key).toHaveValue('');
  await expect(key).toHaveAttribute('placeholder', 'Saved. Paste a new one to replace it.');
  expect(backend.sent).toEqual([{ url: URL_SAVED, key: KEY }]);

  await immich.getByRole('textbox', { name: 'Address' }).fill('http://photos.local:2283');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => backend.sent.at(-1)).toEqual({ url: 'http://photos.local:2283' });

  await immich.getByRole('button', { name: 'Disconnect' }).click();
  await expect(immich.getByRole('textbox', { name: 'Address' })).toBeDisabled();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(immich.getByText('Not set up')).toBeVisible();
  expect(backend.sent.at(-1)).toEqual({ remove: true });
});
