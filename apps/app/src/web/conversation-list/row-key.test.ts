import { expect, test } from 'bun:test';

import { rowKey } from './row-key';

test("a row shows a ticket's key and no generated id", () => {
  expect(rowKey('TEST-428')).toBe('TEST-428');
  expect(rowKey('chat-f8ff6bcc-1d2e-4f3a-9b8c-0123456789ab')).toBeUndefined();
  expect(rowKey('task-0b9e3c1a-5d4f-4a2b-8c6d-0123456789ab')).toBeUndefined();
  expect(rowKey('chat-split')).toBeUndefined();
  expect(rowKey('')).toBeUndefined();
});
