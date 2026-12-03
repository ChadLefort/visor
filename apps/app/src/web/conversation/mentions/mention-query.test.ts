import { expect, it } from 'bun:test';

import { conversationDirectory } from '@visor/shared/code/file-mentions';
import { findMentions } from '@visor/shared/composer/mentions';

import { bareMention, mentionQuery, replaceMentionQuery } from './mention-query';

it('scopes file suggestions to the owning worktree before the repository, never a global directory', () => {
  expect(conversationDirectory({ workspace: '/worktree', repository: '/project' })).toBe(
    '/worktree',
  );
  expect(conversationDirectory({ repository: '/project' })).toBe('/project');
  expect(conversationDirectory({})).toBeUndefined();
});

it('starts a mention query only at a standalone @ token and a collapsed caret', () => {
  expect(mentionQuery('@', 1)).toEqual({ from: 0, to: 1, query: '' });
  expect(mentionQuery('Read @src/app rest', 13)).toEqual({ from: 5, to: 13, query: 'src/app' });
  expect(mentionQuery('mail@example.test', 17)).toBeUndefined();
  expect(mentionQuery('@file', 1, 5)).toBeUndefined();
  expect(mentionQuery('@file\nnext', 10)).toBeUndefined();
  expect(mentionQuery(`@${'x'.repeat(301)}`, 302)).toBeUndefined();
  expect(
    replaceMentionQuery(
      'Read @src/app rest',
      { from: 5, to: 13, query: 'src/app' },
      '@src/app.ts ',
    ),
  ).toEqual({ content: 'Read @src/app.ts  rest', cursor: 17 });
});

it('uses the same opening boundaries as the resolver', () => {
  const sources = { instances: [{ name: 'Tower', url: 'https://tower.test' }], models: [] };

  for (const prefix of ['', ' ', '\n', '(', '[', '{', 'x', '.', '`']) {
    const text = `${prefix}@tower`;
    const resolved = findMentions(text, sources).length > 0;

    expect(resolved).toBe(['', ' ', '\n', '(', '[', '{'].includes(prefix));
    expect(Boolean(mentionQuery(text, text.length))).toBe(resolved);
  }
});

it.each([
  ['@x', 'x'],
  ['@@x', undefined],
  ['word@@x', undefined],
  ['@x@y', undefined],
  ['@x@', undefined],
  ['@', ''],
  ['a@b.c', undefined],
  ['@src/app.ts', 'src/app.ts'],
  ['@@src/app.ts', undefined],
  ['word@@src/app.ts', undefined],
] as const)('agrees with the attached-file resolver for %s', (text, expectedQuery) => {
  const sources = { instances: [], models: [], files: ['x', 'y', 'b.c', 'src/app.ts'] };
  const query = mentionQuery(text, text.length);

  expect(query?.query).toBe(expectedQuery);
  expect(findMentions(text, sources)).toEqual(
    query && sources.files.includes(query.query)
      ? [{ from: query.from, to: query.to, mention: { kind: 'file', path: query.query } }]
      : [],
  );
});

it('tells a bare @ from the start of a token already in the text', () => {
  const at = (text: string, caret: number) => {
    const found = mentionQuery(text, caret);

    return Boolean(found && bareMention(text, found));
  };

  expect(at('@reviewer @', 11)).toBe(true);
  expect(at('@reviewer @ check', 11)).toBe(true);
  expect(at('@reviewer @anthropic/claude-opus-5-5:high check', 11)).toBe(false);
  expect(at('@reviewer @op', 13)).toBe(false);
});
