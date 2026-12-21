import { expect, it } from 'bun:test';

import { adfMarkdown, ticketDescription } from './ticket-description';
import descriptions from './ticket-description.fixtures.json';

// The iPhone app reads the same cases, since it writes a ticket's description itself.
it.each(descriptions)('writes a description as Markdown: $name', ({ raw, markdown }) => {
  expect(ticketDescription(raw).text).toBe(markdown);
});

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
  ]) {
    expect(ticketDescription(input)).toEqual({ text: input });
  }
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
  ).toBe('``a`b``');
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

const doc = (...content: unknown[]) => ({ type: 'doc', version: 1, content });

const text = (value: string, ...marks: string[]) => ({
  type: 'text',
  text: value,
  ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}),
});

const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content });

it('escapes only what Markdown would read as formatting, so the text stays readable', () => {
  expect(
    adfMarkdown(
      doc(
        paragraph(text("It's done (mostly). Use snake_case and 50% of #1, a+b = c!")),
        paragraph(text('1. not a list')),
        paragraph(text('- nor this, *nor* _that_ [x] a|b ~c~ <tag> &amp;')),
        { type: 'heading', attrs: { level: 2 }, content: [text('Issue #')] },
      ),
    ),
  ).toBe(
    [
      "It's done (mostly). Use snake_case and 50% of #1, a+b = c!",
      String.raw`1\. not a list`,
      String.raw`\- nor this, \*nor\* \_that\_ \[x\] a\|b \~c\~ \<tag> \&amp;`,
      String.raw`## Issue \#`,
    ].join('\n\n'),
  );
});

it('keeps spaces outside markers, joins runs Jira split and pads code only when it must', () => {
  expect(
    adfMarkdown(
      doc(
        paragraph(
          text('the '),
          text('component', 'strong'),
          text(' library ', 'strong'),
          text('write-up, '),
          text('code', 'code', 'strong'),
          text(' and '),
          text('`tick`', 'code'),
        ),
      ),
    ),
  ).toBe('the **component library** write-up, **`code`** and `` `tick` ``');
});

it('writes smart links, code languages and, when asked, mentions that keep their account', () => {
  const value = doc(
    paragraph(
      text('Ask '),
      { type: 'mention', attrs: { id: '557058:abc-123', text: '@Chell Johnson' } },
      text(' about '),
      { type: 'inlineCard', attrs: { url: 'https://example.atlassian.net/browse/CL-1' } },
    ),
    { type: 'codeBlock', attrs: { language: 'ts' }, content: [text('const a = 1;')] },
  );

  expect(adfMarkdown(value)).toBe(
    'Ask @Chell Johnson about <https://example.atlassian.net/browse/CL-1>\n\n```ts\nconst a = 1;\n```',
  );
  expect(adfMarkdown(value, { mentions: true })).toStartWith(
    'Ask [@Chell Johnson](mention:557058:abc-123) about',
  );
});

it('keeps a nested list tight under its item and drops paragraphs that only add space', () => {
  const item = (...content: unknown[]) => ({ type: 'listItem', content });

  expect(
    adfMarkdown(
      doc(
        {
          type: 'bulletList',
          content: [
            item(paragraph(text('Add')), {
              type: 'orderedList',
              attrs: { order: 3 },
              content: [item(paragraph(text('three'))), item(paragraph(text('four')))],
            }),
          ],
        },
        paragraph(),
        { type: 'rule' },
      ),
    ),
  ).toBe('- Add\n  3. three\n  4. four\n\n---');
});


it('writes tables as GFM tables, one line a row, with every pipe escaped', () => {
  const cell = (type: string, ...content: unknown[]) => ({ type, attrs: {}, content });
  const row = (...content: unknown[]) => ({ type: 'tableRow', content });

  expect(
    adfMarkdown(
      doc({
        type: 'table',
        content: [
          row(
            cell('tableHeader', paragraph(text('Run'))),
            cell('tableHeader', paragraph(text('Wait p95'))),
          ),
          row(
            cell('tableCell', paragraph(text('a|b')), paragraph(text('second'))),
            cell('tableCell', paragraph(text('x || y', 'code'))),
          ),
          row(cell('tableCell', paragraph(text('short row')))),
        ],
      }),
    ),
  ).toBe(
    [
      '| Run | Wait p95 |',
      '| --- | --- |',
      '| a\\|b second | `x \\|\\| y` |',
      '| short row |  |',
    ].join('\n'),
  );
});

it('writes panels as quotes, expands under their title, statuses as code and task lists', () => {
  expect(
    adfMarkdown(
      doc(
        { type: 'panel', attrs: { panelType: 'info' }, content: [paragraph(text('Heads up'))] },
        {
          type: 'expand',
          attrs: { title: 'Details' },
          content: [paragraph(text('Status '), { type: 'status', attrs: { text: 'DONE' } })],
        },
        {
          type: 'taskList',
          content: [
            { type: 'taskItem', attrs: { state: 'DONE' }, content: [text('Ship')] },
            { type: 'taskItem', attrs: { state: 'TODO' }, content: [text('Tell')] },
          ],
        },
      ),
    ),
  ).toBe('> Heads up\n\n**Details**\n\nStatus `DONE`\n\n- [x] Ship\n- [ ] Tell');
});
