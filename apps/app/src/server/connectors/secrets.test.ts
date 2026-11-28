import { expect, test } from 'bun:test';

import type { SecretRow } from '~/server/database/secret-rows';
import { createDiscordConfigStore } from '~/server/discord/config';
import { createGoogleConfigStore } from '~/server/google/config';
import { createHomeAssistantConfigStore } from '~/server/home-assistant/config';
import { createVaultConfigStore } from '~/server/vault/config';

type Fixture = {
  name: string;
  store: (row: SecretRow) => { read: () => Promise<unknown> };
  saved: Record<string, unknown>;
  malformed: Record<string, unknown>;
};

const fixtures: Fixture[] = [
  {
    name: 'Discord',
    store: createDiscordConfigStore,
    saved: { token: 'fixture', allowedUsers: ['a'], homeChannel: 'c' },
    malformed: { token: 'fixture', allowedUsers: ['a', 7] },
  },
  {
    name: 'Home Assistant',
    store: createHomeAssistantConfigStore,
    saved: { url: 'url', token: 'token', voiceKeyHash: 'hash', fast: false },
    malformed: { url: 'url', fast: 'yes' },
  },
  {
    name: 'Google',
    store: createGoogleConfigStore,
    saved: { clientId: 'id', clientSecret: 'secret', refreshToken: 'refresh' },
    malformed: { client_id: 'id', client_secret: 'secret', refresh_token: 'refresh' },
  },
  {
    name: 'Vault',
    store: createVaultConfigStore,
    saved: { url: 'url', clientId: 'id', clientSecret: 'secret', password: ' padded ' },
    malformed: { url: 'url', password: 7 },
  },
];

const row = (value: unknown): SecretRow => ({ read: async () => value, write: async () => {} });

test.each(fixtures)(
  '$name reads its saved record and refuses a malformed one rather than dropping it',
  async ({ store, saved, malformed }) => {
    expect(await store(row(saved)).read()).toEqual(saved);
    await expect(store(row(malformed)).read()).rejects.toThrow();
  },
);

test('Discord defaults are fresh for each read', async () => {
  const config = createDiscordConfigStore(row(undefined));

  (await config.read()).allowedUsers.push('changed');
  expect(await config.read()).toEqual({ allowedUsers: [] });
});
