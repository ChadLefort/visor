import { expect, it } from 'bun:test';

import { parseFrontmatter } from '@earendil-works/pi-coding-agent';

import { readFrontmatter } from './definition-catalog';

it.each([
  ['mapping with body', '---\ndescription: Check the build\nenabled: true\n---\n\nRun checks.\n'],
  ['CRLF lines', '---\r\ndescription: Windows\r\n---\r\n\r\nLine 1\r\nLine 2  \r\n'],
  ['empty YAML', '---\n\n---\nBody text'],
  ['null YAML', '---\nnull\n---\nBody text'],
  ['trailing spaces after body', '---\nname: reviewer\n---\n\n  Trimmed body\n  '],
])('matches Pi frontmatter parsing for %s', (_label, content) => {
  expect(readFrontmatter(content)).toEqual({ kind: 'parsed', ...parseFrontmatter(content) });
});

it('treats non-object YAML frontmatter as empty fields and reports missing or malformed headers', () => {
  expect(readFrontmatter('---\nscalar\n---\nBody')).toEqual({
    kind: 'parsed',
    frontmatter: {},
    body: 'Body',
  });
  expect(readFrontmatter('---\n- item\n---\nBody')).toEqual({
    kind: 'parsed',
    frontmatter: {},
    body: 'Body',
  });
  expect(readFrontmatter('No frontmatter here')).toEqual({ kind: 'missing' });
  expect(readFrontmatter('---\nbad: [unclosed\n---\nBody')).toEqual({
    kind: 'malformed',
    yaml: 'bad: [unclosed',
  });
});
