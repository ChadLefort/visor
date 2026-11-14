import { expect, test } from 'bun:test';

import { commentHint, commentIdLine, commentIdsIn, hideCommentIds } from './comment-ids';

const REVIEW = [
  commentHint('## Code review'),
  'Please look.',
  `### 1. \`src/a.ts:1\`\n${commentIdLine('one')}`,
  'Why?',
  `### 2. \`src/b.ts:2\`\n${commentIdLine('two-2')}`,
  '```html\n<!-- comment: not-this -->\n<!-- a comment of the page -->\n```',
  'And this?',
].join('\n\n');

test('finds the ids under the headings, not in the code a review quotes', () => {
  expect(commentIdsIn(REVIEW)).toEqual(['one', 'two-2']);
  expect(commentIdsIn('<!-- comment: loose -->')).toEqual([]);
});

test('the owner reads the review without the ids or the hint, and the code stays', () => {
  const shown = hideCommentIds(REVIEW);

  expect(shown.startsWith('## Code review\n\nPlease look.\n\n### 1. `src/a.ts:1`\n\nWhy?')).toBe(
    true,
  );
  expect(shown).not.toContain('action `resolve`');
  expect(shown).not.toContain('comment: one');
  expect(shown).not.toContain('comment: two-2');
  expect(shown).toContain('<!-- comment: not-this -->');
  expect(shown).toContain('<!-- a comment of the page -->');
});

test('a review sent before the comment tools merged still hides its hint', () => {
  const old =
    '## Code review\n<!-- Each comment below has its id under its heading. Once you have dealt with one, call `resolve_comment` with that id and a short reason. -->\n\nPlease look.';

  expect(hideCommentIds(old)).toBe('## Code review\n\nPlease look.');
});

test('a message with none of it is left alone', () => {
  const text = 'Here is one: <!-- comment: mine -->\n\n### Heading\n<!-- note -->';

  expect(hideCommentIds(text)).toBe(text);
});
