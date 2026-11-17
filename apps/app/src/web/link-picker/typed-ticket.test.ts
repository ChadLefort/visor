import { expect, it } from 'bun:test';

import { typedTicketKey } from './typed-ticket';

it('finds the first key standing on its own in a title', () => {
  expect(typedTicketKey('Fix TEST-5394 redirect loop')).toBe('TEST-5394');
  expect(typedTicketKey('AP-12: then AP-13')).toBe('AP-12');
  expect(typedTicketKey('https://example.atlassian.net/browse/OPS2-7')).toBe('OPS2-7');
  expect(typedTicketKey("Review TEST-5394's copy")).toBe('TEST-5394');
});

it('leaves out what only looks like part of a key', () => {
  expect(typedTicketKey('Buy milk')).toBeUndefined();
  expect(typedTicketKey('lowercase ap-12')).toBeUndefined();
  expect(typedTicketKey('XAP-12-3 and 2AP-4')).toBeUndefined();
  expect(typedTicketKey('AP-')).toBeUndefined();
});

it('takes only a key in the projects named, when it’s given them', () => {
  expect(typedTicketKey('Encode as UTF-8 for AP-77', ['AP'])).toBe('AP-77');
  expect(typedTicketKey('Encode as UTF-8', ['AP'])).toBeUndefined();
  expect(typedTicketKey('Encode as UTF-8')).toBe('UTF-8');
});
