import { afterEach, expect, it } from 'bun:test';

import { createAuthFixture } from '@/server/auth/auth.fixture';
import { openOwnedStore } from '@/server/database/owned-store';

import { createSecretRows } from './secret-rows';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

it('forgets a row written with nothing, so leaving a linked group survives a restart', async () => {
  const fixture = await createAuthFixture();

  cleanups.push(fixture.close);

  const row = createSecretRows(fixture.store)('link');

  await row.write({ self: 'https://mac.example' });
  expect(await row.read()).toEqual({ self: 'https://mac.example' });

  await row.write(undefined);
  expect(await row.read()).toBeUndefined();
  await fixture.store.close();

  const reopened = await openOwnedStore({ database: fixture.database });

  cleanups.push(() => reopened.close());

  expect(await createSecretRows(reopened)('link').read()).toBeUndefined();
});
