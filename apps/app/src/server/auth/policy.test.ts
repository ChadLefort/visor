import { expect, test } from 'bun:test';

import { localUsername, validateLocalOwnerName } from './policy';

test('OS account names become valid Visor usernames', () => {
  for (const [osName, username] of [
    ['cj', 'cj_'],
    ['chell-johnson', 'chell_johnson'],
    ['chell.johnson', 'chell.johnson'],
    ['a'.repeat(40), 'a'.repeat(30)],
  ] as const) {
    expect(localUsername(osName)).toBe(username);
    expect(validateLocalOwnerName({ username: localUsername(osName), name: osName })).toBeTruthy();
  }
});
