import { expect, test } from 'bun:test';

import { createMemorySecretRows } from '@/server/database/secret-rows';

import { createPrefs } from './prefs';

test("a damaged id gets a new one and keeps the owner's choices", async () => {
  const row = createMemorySecretRows()('sharing');

  await row.write({ id: 'not-an-id', enabled: true, name: 'lab', phones: 3 });

  const prefs = await createPrefs(row).read();

  expect(prefs).toMatchObject({ enabled: true, name: 'lab', phones: 3 });
  expect(prefs.id).toMatch(/^[0-9a-f]{16}$/);
  expect(await row.read()).toEqual(prefs);
});

test('a new profile starts with an id and no phones', async () => {
  const prefs = await createPrefs(createMemorySecretRows()('sharing')).read();

  expect(prefs).toEqual({
    id: expect.stringMatching(/^[0-9a-f]{16}$/),
    phones: 0,
    macAuthorities: [],
  });
});
