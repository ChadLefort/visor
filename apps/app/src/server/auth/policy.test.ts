import { expect, test } from 'bun:test';

import { localUsername, validateLocalOwnerName } from './policy';

test('OS account names become valid Visor usernames', () => {
  for (const [osName, username] of [
    ['cj', 'cj_'],
    ['chad-lefort', 'chad_lefort'],
    ['chad.lefort', 'chad.lefort'],
    ['a'.repeat(40), 'a'.repeat(30)],
  ] as const) {
    expect(localUsername(osName)).toBe(username);
    expect(validateLocalOwnerName({ username: localUsername(osName), name: osName })).toBeTruthy();
  }
});
