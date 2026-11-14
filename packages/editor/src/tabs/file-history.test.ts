import { expect, test } from 'bun:test';

import { noteClosedTab, noteRecentFile, recentFiles, takeClosedTab } from './file-history';

test('recent files are most recent first, once each, per project', () => {
  noteRecentFile('/one', 'a.ts');
  noteRecentFile('/one', 'b.ts');
  noteRecentFile('/one', 'a.ts');
  noteRecentFile('/two', 'c.ts');

  expect(recentFiles('/one')).toEqual(['a.ts', 'b.ts']);
  expect(recentFiles('/two')).toEqual(['c.ts']);
});

test('reopening takes the last closed that can open, and forgets what can’t', () => {
  for (const path of ['a.ts', 'b.ts', 'c.ts']) noteClosedTab('/three', path);

  expect(takeClosedTab('/three', (path) => path !== 'c.ts')).toBe('b.ts');
  expect(takeClosedTab('/three', () => true)).toBe('a.ts');
  expect(takeClosedTab('/three', () => true)).toBeUndefined();
});
