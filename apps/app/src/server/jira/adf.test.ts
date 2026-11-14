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
