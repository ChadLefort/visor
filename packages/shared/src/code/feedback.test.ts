import { expect, test } from 'bun:test';

import { hideCommentIds } from './comment-ids';
import type { CodeComment } from './comments';
import { assertFitsMessage, feedbackWriter } from './feedback';

const { feedbackMessage } = feedbackWriter(() => 'typescript');

const COMMENT: CodeComment = {
  id: 'diff',
  scope: 'working',
  path: 'src/app.ts',

  line: 4,
  endLine: 4,
  text: 'const a = 1;\n',
  note: 'Why one?',
};

const snippet = (extra: Partial<CodeComment>): CodeComment => ({
  id: 'one',
  path: 'src/b.ts',
  line: 2,
  text: 'const b = 2;',
  ...extra,
});

test('plain text stays as it is', () => {
  expect(feedbackMessage({ typed: 'hello' })).toBe('hello');
});

test('plain yanks follow the text', () => {
  expect(feedbackMessage({ typed: 'look', snippets: [snippet({})] })).toBe(
    'look\n\n`src/b.ts:2`\n```typescript\nconst b = 2;\n```',
  );
});

test('comments from a diff and a file make one review, with what’s typed as its note', () => {
  const message = feedbackMessage({
    typed: 'Please fix these.',
    note: 'Overall.',
    comments: [COMMENT],
    snippets: [snippet({ note: 'And this?' })],
  });

  expect(
    hideCommentIds(message).startsWith('## Code review\n\nOverall.\n\nPlease fix these.\n\n### 1.'),
  ).toBe(true);
  expect(message).toContain('### 1. `src/app.ts` new line 4');
  expect(hideCommentIds(message)).toContain(
    '### 2. `src/b.ts:2`\n\n```typescript\nconst b = 2;\n```\n\nAnd this?',
  );
});

test('a comment on a commit names it, since its lines may have moved since', () => {
  const on = { ...COMMENT, scope: 'commit:abc1234def', commit: 'abc1234def' };

  expect(feedbackMessage({ typed: '', comments: [on] })).toContain(
    '### 1. `src/app.ts` new line 4 in commit abc1234\n',
  );
  expect(feedbackMessage({ typed: '', comments: [{ ...on, commit: undefined }] })).toContain(
    '### 1. `src/app.ts` new line 4\n',
  );
});

test('yanks come after the review', () => {
  const message = feedbackMessage({
    typed: '',
    snippets: [snippet({ id: 'plain', line: 9 }), snippet({ note: 'Why?' })],
  });

  expect(message.indexOf('## Code review')).toBe(0);
  expect(message.indexOf('src/b.ts:9')).toBeGreaterThan(message.indexOf('Why?'));
});

test('a whole-file comment carries the path and the note, none of the text', () => {
  const message = feedbackMessage({
    typed: '',
    snippets: [snippet({ line: 0, text: '', whole: true, note: 'Too big.' })],
  });

  expect(hideCommentIds(message)).toBe(
    '## Code review\n\n### 1. `src/b.ts` (whole file)\n\nToo big.',
  );
});

test('a comment on a blank line has no code to show', () => {
  const message = feedbackMessage({
    typed: '',
    snippets: [snippet({ text: '', note: 'Add one.' })],
  });

  expect(hideCommentIds(message)).toBe('## Code review\n\n### 1. `src/b.ts:2`\n\nAdd one.');
});

test('comments from a diff and a file carry their ids for the agent, and yanks don’t', () => {
  const message = feedbackMessage({
    typed: '',
    comments: [COMMENT],
    snippets: [snippet({ id: 'noted', note: 'And this?' }), snippet({ id: 'yank', line: 9 })],
  });

  expect(message).toContain('### 1. `src/app.ts` new line 4\n<!-- comment: diff -->');
  expect(message).toContain('### 2. `src/b.ts:2`\n<!-- comment: noted -->');
  expect(message).toContain('action `resolve`');
  expect(message).not.toContain('comment: yank');
});

test('nothing but yanks stays plain, with no word of comments', () => {
  expect(feedbackMessage({ typed: 'look', snippets: [snippet({})] })).not.toContain('<!--');
});

test('a reply names its thread, and carries that thread’s id rather than its own', () => {
  const message = feedbackMessage({
    typed: '',
    snippets: [
      snippet({ id: 'reply', text: '', note: 'Leave it.', replyTo: { id: 'c-1', text: 'Risky' } }),
    ],
  });

  expect(message).toContain('### 1. `src/b.ts:2` replying to “Risky”\n<!-- comment: c-1 -->');
  expect(message).not.toContain('comment: reply');
  expect(hideCommentIds(message)).toBe(
    '## Code review\n\n### 1. `src/b.ts:2` replying to “Risky”\n\nLeave it.',
  );
});

test('a message too long for the server says so before sending', () => {
  expect(() => assertFitsMessage('x'.repeat(20_000))).not.toThrow();
  expect(() => assertFitsMessage('x'.repeat(20_001))).toThrow('too much for one message');
});

test('a diff’s own note doesn’t go with comments from a file', () => {
  const message = feedbackMessage({
    typed: '',
    note: 'About the diff.',
    snippets: [snippet({ note: 'About the file.' })],
  });

  expect(message).not.toContain('About the diff.');
  expect(message).toContain('About the file.');
});
