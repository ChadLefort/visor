import { expect, test } from 'bun:test';

import { branchStem } from './stem';

const KEY = 'chat-f8ff6bcc-c6e6-4dec-bb4a-62068aa70fbd';

test("a ticket's branches start with its key, as they always have", () => {
  expect(branchStem({ key: 'PROJ-123', summary: 'Fix the login bug' })).toBe('PROJ-123');
});

test("a chat's start with a few words of its title and a piece of its key", () => {
  expect(branchStem({ key: KEY, summary: 'Test split runs across Visor instances' })).toBe(
    'test-split-runs-across-f8ff',
  );
  expect(branchStem({ key: KEY, summary: 'Réglage: café & crème!' })).toBe(
    'reglage-cafe-creme-f8ff',
  );
  // A title with nothing to slug, or one long word, still gives a short name.
  expect(branchStem({ key: KEY, summary: '✨ 🚀' })).toBe('split-f8ff');
  expect(branchStem({ key: KEY, summary: 'a'.repeat(80) })).toBe(`${'a'.repeat(24)}-f8ff`);
});

test('a stem is lowercase words and digits joined by single hyphens, whatever the title holds', () => {
  for (const summary of ['Test split runs', '..lock/~^:?*[', '-leading hyphen', 'a--b  c'])
    expect(branchStem({ key: KEY, summary })).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
});
