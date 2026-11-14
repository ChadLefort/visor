import { expect, it } from 'bun:test';

import { prefixLines, wrapSelection } from './markdown-editing';

it('wraps and unwraps a selection', () => {
  expect(wrapSelection({ text: 'make it bold', start: 8, end: 12 }, '**')).toEqual({
    text: 'make it **bold**',
    start: 10,
    end: 14,
  });
  expect(wrapSelection({ text: 'make it **bold**', start: 10, end: 14 }, '**')).toEqual({
    text: 'make it bold',
    start: 8,
    end: 12,
  });
  expect(wrapSelection({ text: '', start: 0, end: 0 }, '`').text).toBe('`text`');
});

it('toggles line prefixes across the selection', () => {
  expect(prefixLines({ text: 'a\nb', start: 0, end: 3 }, '- ').text).toBe('- a\n- b');
  expect(prefixLines({ text: '- a\n- b', start: 0, end: 7 }, '- ').text).toBe('a\nb');
  expect(prefixLines({ text: 'a\nb', start: 0, end: 3 }, (index) => `${index + 1}. `).text).toBe(
    '1. a\n2. b',
  );
});
