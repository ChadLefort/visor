import { expect, test } from 'bun:test';

import { markdownToAdf } from './adf';
import { descriptionEdit } from './description';

const doc = (...content: unknown[]) => ({ type: 'doc', version: 1, content });

const text = (value: string, ...marks: unknown[]) => ({
  type: 'text',
  text: value,
  ...(marks.length ? { marks } : {}),
});

const code = { type: 'code' };
const strong = { type: 'strong' };

// Jira gives most blocks an id of its own, which saving lets it give again.
const paragraph = (...content: unknown[]) => ({
  type: 'paragraph',
  attrs: { localId: 'p' },
  content,
});

const item = (...content: unknown[]) => ({ type: 'listItem', attrs: { localId: 'i' }, content });
const bullets = (...content: unknown[]) => ({ type: 'bulletList', content });

const heading = (value: string) => ({
  type: 'heading',
  attrs: { level: 3, localId: 'h' },
  content: [text(value)],
});

// Shaped like a ticket written in Jira's editor: headings, nested lists, code, a blank spacer line.
const ticket = doc(
  heading('Background'),
  paragraph(text("Visor is my local development dashboard. It's the biggest thing I've built.")),
  { type: 'paragraph', content: [] },
  heading('Scope'),
  bullets(
    item(
      paragraph(text('Add '), text('src/content/projects/visor.mdx', code), text(' following:')),
      bullets(
        item(paragraph(text('title: Visor', code), text(', a '), text('subtitle', code))),
        item(
          paragraph(
            text('like the '),
            text('component', strong),
            text(' library ', strong),
            text('write-up'),
          ),
        ),
      ),
    ),
  ),
  paragraph(
    text('Ask '),
    { type: 'mention', attrs: { id: '557058:abc-123', text: '@Chad Lefort', accessLevel: '' } },
    text(' about '),
    { type: 'inlineCard', attrs: { url: 'https://example.atlassian.net/browse/CL-1' } },
    text(' and '),
    text('the docs ', { type: 'link', attrs: { href: 'https://example.com/a_(b)' } }),
    text('now.'),
  ),
  { type: 'orderedList', attrs: { order: 3 }, content: [item(paragraph(text('1. not a list')))] },
  { type: 'codeBlock', attrs: { language: 'ts' }, content: [text('const a = 1;\n```')] },
  {
    type: 'blockquote',
    content: [paragraph(text('quoted'), { type: 'hardBreak' }, text('- line two'))],
  },
  { type: 'rule' },
);

test('a ticket written in Jira opens as plain Markdown that saves back to the same document', () => {
  const edit = descriptionEdit(ticket);

  if (!('markdown' in edit)) throw new Error(edit.locked);

  expect(edit.markdown).toContain(
    '- Add `src/content/projects/visor.mdx` following:\n  - `title: Visor`, a `subtitle`\n  - like the **component library** write-up',
  );
  expect(edit.markdown).toContain(
    'Ask [@Chad Lefort](mention:557058:abc-123) about <https://example.atlassian.net/browse/CL-1>',
  );
  expect(edit.markdown).toContain("Visor is my local development dashboard. It's the biggest");
  // Saved back, the mention, smart link and code language are Jira's again.
  expect(JSON.stringify(markdownToAdf(edit.markdown))).toContain(
    '{"type":"mention","attrs":{"id":"557058:abc-123","text":"@Chad Lefort"}}',
  );
  expect(descriptionEdit(markdownToAdf(edit.markdown))).toEqual(edit);
});

test('no description opens empty', () => {
  expect(descriptionEdit(null)).toEqual({ markdown: '' });
  expect(descriptionEdit(undefined)).toEqual({ markdown: '' });
});

test('a description holding what Markdown can’t keep names it, once each', () => {
  const media = {
    type: 'mediaSingle',
    content: [{ type: 'media', attrs: { id: 'a', type: 'file' } }],
  };

  const table = { type: 'table', content: [{ type: 'tableRow', content: [] }] };
  const underline = text('this', { type: 'underline' });

  expect(descriptionEdit(doc(media, paragraph(underline), table, media))).toEqual({
    locked:
      "Visor can't edit this description without losing its images and attachments, underlined text and tables.",
  });
  expect(descriptionEdit(doc({ type: 'panel', content: [paragraph(text('Note'))] }))).toEqual({
    locked: "Visor can't edit this description without losing its panels.",
  });
  expect(
    descriptionEdit(
      doc(paragraph(text('mail', { type: 'link', attrs: { href: 'mailto:a@b.c' } }))),
    ),
  ).toEqual({
    locked: "Visor can't edit this description without losing its links to non-web addresses.",
  });
});

test('a description Markdown would lay out differently stays in Jira', () => {
  // A heading can't hold a line break in Markdown.
  expect(
    descriptionEdit(
      doc({
        type: 'heading',
        attrs: { level: 2 },
        content: [text('one'), { type: 'hardBreak' }, text('two')],
      }),
    ),
  ).toEqual({ locked: "Visor can't edit this description without changing how it's laid out." });
  expect(descriptionEdit({ type: 'doc', content: 'nope' })).toEqual({
    locked: "Visor can't edit this description, since Jira didn't send it as a document.",
  });
});
