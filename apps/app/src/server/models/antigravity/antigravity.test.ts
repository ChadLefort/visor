import { expect, test } from 'bun:test';

import { ownPiFolder } from '@/server/setup/pi-folder.fixture';

import { hasAntigravityLogin, readAntigravityUsage } from './antigravity';

ownPiFolder();

const store = (...logins: { providerId: string; type: 'oauth' | 'api_key' }[]) => ({
  list: async () => logins,
});

test("only the owner's own Google sign-in counts as Antigravity being signed in", async () => {
  expect(await hasAntigravityLogin(store({ providerId: 'antigravity-acp', type: 'oauth' }))).toBe(
    true,
  );
  expect(await hasAntigravityLogin(store({ providerId: 'antigravity-acp', type: 'api_key' }))).toBe(
    false,
  );
  expect(await hasAntigravityLogin(store({ providerId: 'openai', type: 'oauth' }))).toBe(false);
  expect(
    await hasAntigravityLogin({
      list: async () => {
        throw new Error('Pi credentials are unavailable.');
      },
    }),
  ).toBe(false);
});

test('limits are never read, and no server starts, for an owner who has not signed in', async () => {
  expect(await readAntigravityUsage(new AbortController().signal)).toBeNull();
});
