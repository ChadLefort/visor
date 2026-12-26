import { expect, test } from 'bun:test';

import { developerIdentity } from './developer-identity';

const NAME = 'Developer ID Application: Ada Lovelace (AB12CD34EF)';

// oxlint-disable-next-line visor/comments -- how macOS prints the list
// `security find-identity -p codesigning` lists each identity once as matching and once as valid.
const listing = (...names: string[]) => {
  const rows = names.map((name, index) => `  ${index + 1}) ${'0'.repeat(40)} "${name}"`).join('\n');

  return `Policy: Code Signing\n  Matching identities\n${rows}\n\n  Valid identities only\n${rows}\n`;
};

test('the one Developer ID identity, with its team', () => {
  expect(developerIdentity(listing(NAME))).toEqual({ identity: NAME, team: 'AB12CD34EF' });
});

test('refuses a .p12 without exactly one Developer ID identity', () => {
  expect(() => developerIdentity(listing(NAME, 'Visor Local Signing'))).toThrow(
    `It holds: ${NAME}, Visor Local Signing.`,
  );
  expect(() => developerIdentity(listing('Apple Development: Ada Lovelace (AB12CD34EF)'))).toThrow(
    'exactly one Developer ID Application identity',
  );
  expect(() => developerIdentity(listing())).toThrow('It holds: none.');
});
