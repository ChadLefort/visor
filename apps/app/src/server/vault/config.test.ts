import { expect, test } from 'bun:test';

import { applyVaultUpdate, parseVaultUpdate } from './config';

const saved = {
  url: 'https://vault.example.com',
  clientId: 'user.agent',
  clientSecret: 'client-secret-value',
  password: 'correct horse',
  collection: 'Shared',
};

test('keeps saved secrets when the update leaves them out, and clears the collection on request', () => {
  expect(applyVaultUpdate(saved, { url: 'https://vault.example.com/', collection: '' })).toEqual({
    url: 'https://vault.example.com',
    clientId: 'user.agent',
    clientSecret: 'client-secret-value',
    password: 'correct horse',
  });

  expect(applyVaultUpdate(saved, { url: saved.url, password: 'new one' }).password).toBe('new one');
});

test('remove disconnects everything', () => {
  expect(applyVaultUpdate(saved, { remove: true })).toEqual({});
});

test('turns down unknown fields and addresses that are not web addresses', () => {
  expect(() => parseVaultUpdate({ url: 'ftp://vault' })).toThrow('Vaultwarden address');
  expect(() => parseVaultUpdate({ url: saved.url, token: 'x' })).toThrow();
  expect(() => parseVaultUpdate({ url: saved.url, password: 42 })).toThrow();
});

test('keeps a master password exactly as typed, spaces included', () => {
  expect(applyVaultUpdate(saved, { url: saved.url, password: ' padded ' }).password).toBe(
    ' padded ',
  );
});

test('a new address drops the saved secrets, so they never go to another server', () => {
  const moved = applyVaultUpdate(saved, { url: 'https://elsewhere.example.com' });

  expect(moved.clientSecret).toBeUndefined();
  expect(moved.password).toBeUndefined();
  expect(moved.clientId).toBe('user.agent');
});
