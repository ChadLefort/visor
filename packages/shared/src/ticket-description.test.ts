import { expect, it } from 'bun:test';

import { adfMarkdown, ticketDescription } from './ticket-description';

it('recognizes only a validated ADF document and keeps the original JSON', () => {
  const raw = JSON.stringify({
    version: 1,
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Ticket context' }] },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'A linked title',
            marks: [{ type: 'link', attrs: { href: 'https://example.test/a' } }],
          },
        ],
      },
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'First item', marks: [{ type: 'strong' }] }],
              },
            ],
          },
        ],
      },
      { type: 'codeBlock', content: [{ type: 'text', text: 'const a = `example`;\n```' }] },
      { type: 'futurePanel', content: [{ type: 'text', text: 'Unsupported container text' }] },
    ],
  });

  const description = ticketDescription(raw);

  expect(description.raw).toBe(raw);
  expect(description.text).toContain('## Ticket context');
  expect(description.text).toContain('[A linked title](https://example.test/a)');
  expect(description.text).toContain('- **First item**');
  expect(description.text).toContain('````\nconst a = `example`;\n```\n````');
  expect(description.text).toContain('Unsupported container text');

  for (const input of [
    '{"type":"doc","content":[]}',
    '{"type":"doc","version":1,"content":[null]}',
    '{"user":"literal JSON"}',
    '{"type":',
  ])
    expect(ticketDescription(input)).toEqual({ text: input });
});

it('bounds document traversal and preserves inline code and nested lists', () => {
  let child: unknown = { type: 'text', text: 'too deep' };

  for (let index = 0; index < 70; index++) child = { type: 'paragraph', content: [child] };

  expect(adfMarkdown({ type: 'doc', version: 1, content: [child] })).toBeUndefined();
  expect(
    adfMarkdown({
      type: 'doc',
      version: 1,
      content: [{ type: 'text', text: 'a`b', marks: [{ type: 'code' }] }],
    }),
  ).toBe('`` a`b ``');
  expect(
    adfMarkdown({
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'x',
              marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
            },
          ],
        },
      ],
    }),
  ).toBe('x');
});
