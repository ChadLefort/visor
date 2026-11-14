import { type ImmichSettingsView, ImmichUpdateSchema } from '@visor/shared/integrations/immich';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';
import * as z from 'zod/mini';

// The other connectors, none of them set up.
const UNSET: Record<string, unknown> = {
  '/api/beszel': { tokenSet: false },
  '/api/discord': { tokenSet: false, allowedUsers: [] },
  '/api/google': { credentialsSet: false },
  '/api/home-assistant': {
    fast: false,
    tokenSet: false,
    voiceKeySet: false,
    voicePe: { enabled: false, idle: 'off', brightness: 66 },
  },
  '/api/homepage': { keySet: false },
  '/api/vault': { secretSet: false, passwordSet: false },
};

const KEY = 'immich-api-key-0123456789abcdef';
const URL_SAVED = 'http://immich.local:2283';

// Immich as Visor would answer it: a key it takes, and the albums it then sees. It keeps every body
// the page sent, read as Visor reads it.
const immichBackend = () => {
  let view: ImmichSettingsView = { keySet: false };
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
          ? { keySet: false }
          : { url: update.url, keySet: true, status: { connected: true, albums: 3 } };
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

  // Both go in trimmed, and the key isn't shown again.
  await expect(immich.getByText('Connected', { exact: true })).toBeVisible();
  await expect(immich.getByText('3 albums')).toBeVisible();
  await expect(key).toHaveValue('');
  await expect(key).toHaveAttribute('placeholder', 'Saved. Paste a new one to replace it.');
  expect(backend.sent).toEqual([{ url: URL_SAVED, key: KEY }]);

  // A new address alone keeps the saved key.
  await immich.getByRole('textbox', { name: 'Address' }).fill('http://photos.local:2283');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => backend.sent.at(-1)).toEqual({ url: 'http://photos.local:2283' });

  await immich.getByRole('button', { name: 'Disconnect' }).click();
  await expect(immich.getByRole('textbox', { name: 'Address' })).toBeDisabled();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(immich.getByText('Not set up')).toBeVisible();
  expect(backend.sent.at(-1)).toEqual({ remove: true });
});
