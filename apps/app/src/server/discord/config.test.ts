import { afterEach, expect, it } from 'bun:test';

import { createAuthFixture } from '@/server/auth/auth.fixture';
import { openOwnedStore } from '@/server/database/owned-store';
import { createSecretRows } from '@/server/database/secret-rows';

import { applyDiscordUpdate, createDiscordConfigStore } from './config';

const TOKEN = `${'A'.repeat(24)}.${'B'.repeat(6)}.${'C'.repeat(27)}`;
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

it('keeps the bot in the profile database across restarts', async () => {
  const fixture = await createAuthFixture();

  cleanups.push(fixture.close);

  const config = createDiscordConfigStore(createSecretRows(fixture.store)('discord'));

  expect(await config.read()).toEqual({ allowedUsers: [] });

  await config.write(
    applyDiscordUpdate(await config.read(), {
      token: TOKEN,
      allowedUsers: ['100000000000000001', '100000000000000001'],
      homeChannel: '200000000000000002',
    }),
  );
  await config.write(
    applyDiscordUpdate(await config.read(), { allowedUsers: ['100000000000000001'] }),
  );
  await fixture.store.close();

  const reopened = await openOwnedStore({ database: fixture.database });

  cleanups.push(() => reopened.close());

  expect(await createDiscordConfigStore(createSecretRows(reopened)('discord')).read()).toEqual({
    token: TOKEN,
    allowedUsers: ['100000000000000001'],
  });
});
