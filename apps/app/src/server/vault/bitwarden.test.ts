import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createVault } from './bitwarden';
import type { VaultConfig } from './config';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const GITHUB = '0b8f8f7e-7f43-4d5c-9b1d-0a1b2c3d4e5f';
const NOTES = '1c9a9a8f-8a54-4e6d-8c2e-1b2c3d4e5f60';
const LOCAL = '2daaab90-9b65-4f7e-9d3f-2c3d4e5f6071';
const FORUM = '3ebbbca1-ac76-4a8f-ae4a-3d4e5f607182';

const FAKE_BW = `
const fs = require('node:fs');
const path = require('node:path');
const dir = process.env.BITWARDENCLI_APPDATA_DIR;
const file = path.join(dir, 'state.json');
const state = JSON.parse(fs.readFileSync(file, 'utf8'));
const args = process.argv.slice(2).filter((arg) => arg !== '--nointeraction');
const stdin = args[0] === 'create' ? fs.readFileSync(0, 'utf8') : '';
state.calls.push({ args, session: process.env.BW_SESSION ?? null, clientId: process.env.BW_CLIENTID ?? null, password: process.env.VISOR_VAULT_PASSWORD ?? null, stdin });
const save = () => fs.writeFileSync(file, JSON.stringify(state));
const out = (value) => { save(); process.stdout.write(typeof value === 'string' ? value : JSON.stringify(value)); process.exit(0); };
const fail = (message) => { save(); process.stderr.write(message); process.exit(1); };
const unlocked = () => process.env.BW_SESSION === 'session-' + state.unlocks;
switch (args.join(' ')) {
  case 'status': out({ serverUrl: state.server, status: state.status === 'unlocked' && !unlocked() ? 'locked' : state.status, userEmail: state.status === 'unauthenticated' ? null : 'agent@example.com' });
  case 'logout': state.status = 'unauthenticated'; out('');
  case 'login --apikey': state.status = 'locked'; out('');
  case 'unlock --raw --passwordenv VISOR_VAULT_PASSWORD':
    if (process.env.VISOR_VAULT_PASSWORD !== 'correct horse') fail('Invalid master password.');
    state.unlocks += 1; state.status = 'unlocked'; out('session-' + state.unlocks);
  case 'sync': unlocked() ? out('Syncing complete.') : fail('Vault is locked.');
  case 'list items': unlocked() ? out(state.items) : fail('Vault is locked.');
  case 'list collections --search Shared': out([{ id: 'col-1', name: 'Shared', organizationId: 'org-1' }]);
  case 'generate --uppercase --lowercase --number --special --length 24': out('Generated-Pass-123!');
  default:
    if (args[0] === 'config') { state.server = args[2]; out('Saved setting config.'); }
    if (!unlocked()) fail('Vault is locked.');
    if (args[0] === 'get' && args[1] === 'item') out(state.items.find((item) => item.id === args[2]));
    if (args[0] === 'get' && args[1] === 'totp') out('123456');
    if (args.join(' ') === 'create item') { const item = JSON.parse(Buffer.from(stdin, 'base64').toString()); state.items.push({ ...item, id: 'new-item-id' }); out({ id: 'new-item-id' }); }
    fail('Unknown command: ' + args.join(' '));
}
`;

const ITEMS = [
  {
    id: GITHUB,
    type: 1,
    name: 'GitHub',
    login: {
      username: 'pi-agent',
      password: 'hunter2',
      totp: 'JBSWY3DPEHPK3PXP',
      uris: [
        { uri: 'https://www.github.com/login', match: null },
        { uri: 'https://example.com', match: 5 },
      ],
    },
  },
  {
    id: FORUM,
    type: 1,
    name: 'Message board',
    login: {
      username: 'pi',
      password: 'z',
      uris: [{ uri: 'forum.example.com' }, { uri: 'localhost:3000' }],
    },
  },
  { id: NOTES, type: 2, name: 'A note' },
  {
    id: LOCAL,
    type: 1,
    name: 'App',
    login: { username: 'x', password: 'y', uris: [{ uri: 'androidapp://x' }] },
  },
  { id: 'odd', type: 1, name: 'Odd', login: { uris: 'github.com' } },
];

const setup = async (config: VaultConfig = {}) => {
  const directory = await mkdtemp(join(tmpdir(), 'vault-'));
  const binary = join(directory, 'bw');

  directories.push(directory);
  await writeFile(binary, `#!${process.execPath}\n${FAKE_BW}`);
  await chmod(binary, 0o755);
  await writeFile(
    join(directory, 'state.json'),
    JSON.stringify({
      server: null,
      status: 'unauthenticated',
      unlocks: 0,
      items: ITEMS,
      calls: [],
    }),
  );

  let current: VaultConfig = {
    url: 'https://vault.example.com',
    clientId: 'user.agent',
    clientSecret: 'client-secret-value',
    password: 'correct horse',
    ...config,
  };

  const vault = createVault({ config: async () => current, folder: directory, binary });

  const state = async () =>
    JSON.parse(await readFile(join(directory, 'state.json'), 'utf8')) as {
      server: string;
      items: { name: string; organizationId?: string; collectionIds?: string[]; login: unknown }[];
      calls: { args: string[]; session: string | null; clientId: string | null; stdin: string }[];
    };

  // oxlint-disable-next-line visor/comments -- bw ends prior sessions on a new unlock
  // Another unlock of the same vault, as the owner's own bw would make, ends Visor's session.
  const lapse = async () => {
    const saved = JSON.parse(await readFile(join(directory, 'state.json'), 'utf8'));

    await writeFile(
      join(directory, 'state.json'),
      JSON.stringify({ ...saved, unlocks: saved.unlocks + 1 }),
    );
  };

  return {
    vault,
    state,
    lapse,
    change: (next: VaultConfig) => (current = { ...current, ...next }),
  };
};

test('signs in with the API key, unlocks and lists only web logins, without passwords or odd items', async () => {
  const { vault, state } = await setup();
  const logins = await vault.logins();

  expect(logins).toEqual([
    { id: GITHUB, name: 'GitHub', username: 'pi-agent', sites: ['github.com'], code: true },
    {
      id: FORUM,
      name: 'Message board',
      username: 'pi',
      sites: ['forum.example.com', 'localhost'],
      code: false,
    },
  ]);
  expect(JSON.stringify(logins)).not.toContain('hunter2');

  const { server, calls } = await state();

  expect(server).toBe('https://vault.example.com');
  expect(calls.find((call) => call.args[0] === 'login')?.clientId).toBe('user.agent');
  expect(calls.flatMap((call) => call.args).join(' ')).not.toMatch(/correct horse|client-secret/);
});

test('reads one field at a time and makes codes from the authenticator key', async () => {
  const { vault } = await setup();

  expect(await vault.secret(GITHUB, 'password')).toBe('hunter2');
  expect(await vault.secret(GITHUB, 'username')).toBe('pi-agent');
  expect(await vault.secret(GITHUB, 'code')).toBe('123456');
  await expect(vault.secret('not-an-id', 'password')).rejects.toThrow('Unknown vault login');
});

test('unlocks again when the session lapses', async () => {
  const { vault, state } = await setup();

  await vault.logins();

  const before = (await state()).calls.filter((call) => call.args[0] === 'unlock').length;

  await vault.reset();
  expect(await vault.secret(GITHUB, 'password')).toBe('hunter2');
  expect((await state()).calls.filter((call) => call.args[0] === 'unlock')).toHaveLength(
    before + 1,
  );
});

test('unlocks again when bw says the session it was using has locked', async () => {
  const { vault, state, lapse } = await setup();

  await vault.logins();
  await lapse();

  expect(await vault.secret(GITHUB, 'password')).toBe('hunter2');
  expect((await state()).calls.filter((call) => call.args[0] === 'unlock')).toHaveLength(2);
});

test('saves a generated login to the shared collection, sending it on stdin', async () => {
  const { vault, state } = await setup({ collection: 'Shared' });

  const saved = await vault.saveLogin({
    name: 'Forum',
    site: 'https://forum.example.com',
    username: 'pi',
  });

  expect(saved).toEqual({ id: 'new-item-id', password: 'Generated-Pass-123!' });

  const { items, calls } = await state();
  const created = items.find((item) => item.name === 'Forum');

  expect(created).toMatchObject({
    organizationId: 'org-1',
    collectionIds: ['col-1'],
    login: { username: 'pi', password: 'Generated-Pass-123!' },
  });
  expect(calls.flatMap((call) => call.args).join(' ')).not.toContain('Generated-Pass');
});

test('reports a wrong master password instead of throwing', async () => {
  const { vault } = await setup({ password: 'wrong' });

  expect(await vault.check()).toEqual({ connected: false, error: 'Invalid master password.' });
});

test('reads the account once, then checks with only the logins', async () => {
  const { vault, state } = await setup();
  const connected = { connected: true, logins: 2, account: 'agent@example.com' };

  expect(await vault.check()).toEqual(connected);

  const before = (await state()).calls.length;

  expect(await vault.check()).toEqual(connected);
  expect((await state()).calls.slice(before).map(({ args }) => args)).toEqual([['list', 'items']]);
});

test('stays off until every setting is saved', async () => {
  const { vault, state } = await setup({ password: undefined });

  expect(await vault.check()).toEqual({ connected: false });
  await expect(vault.logins()).rejects.toThrow('Set up Vaultwarden');
  expect((await state()).calls).toEqual([]);
});
