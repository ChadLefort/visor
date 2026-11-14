import { expect, test } from 'bun:test';

import { SearchQuery } from '@codemirror/search';
import { EditorState } from '@codemirror/state';

import { countText, matchCount } from './count';

const counted = (doc: string, search: string, selection?: { anchor: number; head: number }) =>
  countText(matchCount(EditorState.create({ doc, selection }), new SearchQuery({ search })));

test('the count says how many match, and which one is selected', () => {
  expect(counted('a b a b a', 'a')).toBe('3 matches');
  expect(counted('a b a b a', 'a', { anchor: 4, head: 5 })).toBe('2 of 3');
  expect(counted('a b a', 'z')).toBe('No results');
  expect(counted('a b a', '')).toBe('');
  expect(counted('x'.repeat(6000), 'x')).toBe('5000+ matches');
});
