import { expect, it } from 'bun:test';

import { typedTicketKey } from './typed-ticket';

const PROJECTS = ['TEST', 'OPS2'];

it('finds the first key in a known project standing on its own in a title', () => {
  expect(typedTicketKey('Fix TEST-5394 redirect loop', PROJECTS)).toBe('TEST-5394');
  expect(typedTicketKey('TEST-12: then TEST-13', PROJECTS)).toBe('TEST-12');
  expect(typedTicketKey('https://example.atlassian.net/browse/OPS2-7', PROJECTS)).toBe('OPS2-7');
  expect(typedTicketKey("Review TEST-5394's copy", PROJECTS)).toBe('TEST-5394');
  expect(typedTicketKey('Encode as UTF-8 for TEST-77', PROJECTS)).toBe('TEST-77');
});

it('takes no word that only looks like a key, nor one from a project it doesn’t know', () => {
  // oxlint-disable-next-line unicorn/text-encoding-identifier-case -- Words that look like ticket keys, not encoding arguments.
  for (const text of ['UTF-8', 'COVID-19', 'ISO-8601', 'NOV-17', 'Buy milk', 'BUG-12']) {
    expect(typedTicketKey(text, PROJECTS)).toBeUndefined();
  }
});

it('reads the key a branch name starts with', () => {
  expect(typedTicketKey('Push TEST-1234-fix', PROJECTS)).toBe('TEST-1234');
});

it('leaves out what is only part of a key or a number', () => {
  expect(typedTicketKey('Version TEST-12-3', PROJECTS)).toBeUndefined();
  expect(typedTicketKey('lowercase test-12', PROJECTS)).toBeUndefined();
  expect(typedTicketKey('XTEST-12 and 2TEST-4', PROJECTS)).toBeUndefined();
  expect(typedTicketKey('TEST-', PROJECTS)).toBeUndefined();
});

it('finds nothing without the project keys', () => {
  expect(typedTicketKey('Fix TEST-5394', [])).toBeUndefined();
});
