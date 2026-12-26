import { expect, test } from 'bun:test';

import { developerIdentity } from './developer-identity';

const NAME = 'Developer ID Application: Ada Lovelace (AB12CD34EF)';
const OLD = 'A'.repeat(40);
const RENEWED = 'B'.repeat(40);

const listing = (...identities: [hash: string, name: string][]) => {
  const rows = identities.map(([hash, name], index) => `  ${index + 1}) ${hash} "${name}"\n`);

  return `${rows.join('')}     ${identities.length} valid identities found\n`;
};

test('the one Developer ID identity, beside the ones for development', () => {
  const output = listing(
    [OLD, 'Apple Development: Ada Lovelace (ZY98XW76VU)'],
    [RENEWED, NAME],
    [OLD, 'Visor Local Signing'],
  );

  expect(developerIdentity(output)).toBe(NAME);
});

test('a renewed certificate has the same name, so its hash picks it', () => {
  const output = listing([OLD, NAME], [RENEWED, NAME]);

  expect(() => developerIdentity(output)).toThrow('needs one Developer ID Application identity');
  expect(() => developerIdentity(output, NAME)).toThrow('must name one');
  expect(developerIdentity(output, RENEWED)).toBe(RENEWED);
});

test('refuses a Mac without one, and a choice that is no Developer ID', () => {
  const development = 'Apple Development: Ada Lovelace (ZY98XW76VU)';

  expect(() => developerIdentity(listing())).toThrow('this Mac has: none.');
  expect(() => developerIdentity(listing([OLD, development]), development)).toThrow(
    'must name one',
  );
});
