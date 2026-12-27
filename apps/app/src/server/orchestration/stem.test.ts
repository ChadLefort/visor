import { expect, test } from 'bun:test';

import { branchStem } from './stem';

const KEY = 'chat-f8ff6bcc-c6e6-4dec-bb4a-62068aa70fbd';

test("a chat's start with a few words of its title and a piece of its key", () => {
  expect(branchStem({ key: KEY, summary: 'Test split runs across Visor instances' })).toBe(
    'test-split-runs-across-f8ff',
  );
  expect(branchStem({ key: KEY, summary: 'Réglage: café & crème!' })).toBe(
    'reglage-cafe-creme-f8ff',
  );
  expect(branchStem({ key: KEY, summary: '✨ 🚀' })).toBe('split-f8ff');
  expect(branchStem({ key: KEY, summary: 'a'.repeat(80) })).toBe(`${'a'.repeat(24)}-f8ff`);
});
