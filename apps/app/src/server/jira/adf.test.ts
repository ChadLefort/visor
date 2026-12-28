import { expect, test } from 'bun:test';

import { markdownToAdf } from './adf';

test('comment Markdown becomes an Atlassian document with real mentions', () => {
  expect(
    markdownToAdf(
      'Thanks [@Cave](mention:demo-cave), see **this** and [docs](https://example.com).\n\n- one\n- `two`\n\n```ts\nconst a = 1;\n```',
    ),
  ).toEqual({
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Thanks ' },
          { type: 'mention', attrs: { id: 'demo-cave', text: '@Cave' } },
          { type: 'text', text: ', see ' },
          { type: 'text', text: 'this', marks: [{ type: 'strong' }] },
          { type: 'text', text: ' and ' },
          {
            type: 'text',
            text: 'docs',
            marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
          },
          { type: 'text', text: '.' },
        ],
      },
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'one' }] }],
          },
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'two', marks: [{ type: 'code' }] }],
              },
            ],
          },
        ],
      },
      {
        type: 'codeBlock',
        attrs: { language: 'ts' },
        content: [{ type: 'text', text: 'const a = 1;' }],
      },
    ],
  });
});

test('links that are neither web addresses nor mentions keep only their text', () => {
  expect(markdownToAdf('[run](javascript:alert(1))').content).toEqual([
    { type: 'paragraph', content: [{ type: 'text', text: 'run' }] },
  ]);
});

test('an address in angle brackets is a smart link, while a bare or named one stays a link', () => {
  expect(
    markdownToAdf('<https://example.com/a> https://example.com/b [c](https://example.com/c)')
      .content,
  ).toEqual([
    {
      type: 'paragraph',
      content: [
        { type: 'inlineCard', attrs: { url: 'https://example.com/a' } },
        { type: 'text', text: ' ' },
        {
          type: 'text',
          text: 'https://example.com/b',
          marks: [{ type: 'link', attrs: { href: 'https://example.com/b' } }],
        },
        { type: 'text', text: ' ' },
        {
          type: 'text',
          text: 'c',
          marks: [{ type: 'link', attrs: { href: 'https://example.com/c' } }],
        },
      ],
    },
  ]);
});

test('a numbered list keeps where it starts and an empty item still holds a paragraph', () => {
  expect(markdownToAdf('3. three\n4. four\n\n-\n').content).toEqual([
    {
      type: 'orderedList',
      attrs: { order: 3 },
      content: [
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'three' }] }],
        },
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'four' }] }],
        },
      ],
    },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] },
  ]);
});

const linkTo = (href: string) => [{ type: 'link', attrs: { href } }];

test('an image that is not attached becomes a link to it', () => {
  expect(markdownToAdf('![shot](https://example.com/a.png)').content).toEqual([
    {
      type: 'paragraph',
      content: [{ type: 'text', text: 'shot', marks: linkTo('https://example.com/a.png') }],
    },
  ]);
  expect(markdownToAdf('![](https://example.com/a.png)').content).toEqual([
    {
      type: 'paragraph',
      content: [
        {
          type: 'text',
          text: 'https://example.com/a.png',
          marks: linkTo('https://example.com/a.png'),
        },
      ],
    },
  ]);
  expect(
    markdownToAdf('[![build](https://example.com/badge.svg)](https://example.com/ci)').content,
  ).toEqual([
    {
      type: 'paragraph',
      content: [{ type: 'text', text: 'build', marks: linkTo('https://example.com/ci') }],
    },
  ]);
});

test('reference links and images go where their definitions say, wherever those are', () => {
  expect(
    markdownToAdf(
      '- see **[the design][1]** and ![shot][Two]\n\n[1]: https://example.com/d\n\n> [two]: https://example.com/a.png',
    ).content,
  ).toEqual([
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'see ' },
                {
                  type: 'text',
                  text: 'the design',
                  marks: [{ type: 'strong' }, ...linkTo('https://example.com/d')],
                },
                { type: 'text', text: ' and ' },
                { type: 'text', text: 'shot', marks: linkTo('https://example.com/a.png') },
              ],
            },
          ],
        },
      ],
    },
  ]);
});

test('a footnote keeps its mark and its text', () => {
  expect(markdownToAdf('Done[^1]\n\n[^1]: Except iOS.').content).toEqual([
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Done' },
        { type: 'text', text: '[1]' },
      ],
    },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: '[1] ' },
        { type: 'text', text: 'Except iOS.' },
      ],
    },
  ]);
});

test('a footnote that starts with something other than text has its mark on a line above', () => {
  const mark = { type: 'paragraph', content: [{ type: 'text', text: '[1]' }] };

  expect(markdownToAdf('See[^1]\n\n[^1]:\n    - First\n').content.slice(1)).toEqual([
    mark,
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First' }] }],
        },
      ],
    },
  ]);
  expect(markdownToAdf('See[^1]\n\n[^1]:\n    ```\n    code\n    ```\n').content.slice(1)).toEqual([
    mark,
    { type: 'codeBlock', content: [{ type: 'text', text: 'code' }] },
  ]);
});
