import { expect, test } from 'bun:test';

import { jiraImages } from '@visor/shared/jira-attachments';

import { markdownToAdf } from './adf';
import { descriptionEdit, descriptionMedia } from './description';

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
    { type: 'mention', attrs: { id: '557058:abc-123', text: '@Chell Johnson', accessLevel: '' } },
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
    'Ask [@Chell Johnson](mention:557058:abc-123) about <https://example.atlassian.net/browse/CL-1>',
  );
  expect(edit.markdown).toContain("Visor is my local development dashboard. It's the biggest");
  // Saved back, the mention, smart link and code language are Jira's again.
  expect(JSON.stringify(markdownToAdf(edit.markdown))).toContain(
    '{"type":"mention","attrs":{"id":"557058:abc-123","text":"@Chell Johnson"}}',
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

// Shaped like Jira Cloud's: a Media Services file named by its alt, and the issue's attachment list.
const image = (id: string, alt: string) => ({
  type: 'mediaSingle',
  attrs: { layout: 'center', width: 640 },
  content: [
    {
      type: 'media',
      attrs: { id, type: 'file', collection: '', alt, width: 1280, height: 720 },
    },
  ],
});

const attachment = (id: string, filename: string, mimeType = 'image/png') => ({
  id,
  filename,
  mimeType,
  size: 1024,
});

const attachments = [
  attachment('10010', 'shot.png'),
  attachment('10011', 'diagram.jpeg', 'image/jpeg'),
  attachment('10012', 'notes.pdf', 'application/pdf'),
  attachment('10013', 'twice.png'),
  attachment('10014', 'twice.png'),
];

test('an image in a description shows from its attachment and saves back as Jira had it', () => {
  const shot = image('5e1f0c2a-uuid', 'shot.png');
  const diagram = image('7a2b9d4c-uuid', 'diagram.jpeg');
  const description = doc(paragraph(text('Before')), shot, paragraph(text('After')), diagram);
  const images = jiraImages(attachments);
  const edit = descriptionEdit(description, images);

  if (!('markdown' in edit)) throw new Error(edit.locked);

  expect(edit.markdown).toBe(
    'Before\n\n![shot.png](/api/jira/attachments/10010)\n\nAfter\n\n![diagram.jpeg](/api/jira/attachments/10011)',
  );

  const media = descriptionMedia(description, images);
  const saved: unknown[] = markdownToAdf(`${edit.markdown}\n\nMore`, media).content;

  expect(saved).toEqual([
    { type: 'paragraph', content: [text('Before')] },
    shot,
    { type: 'paragraph', content: [text('After')] },
    diagram,
    { type: 'paragraph', content: [text('More')] },
  ]);

  // An image the owner deletes is gone, and one that names no image of the issue's is left out.
  const kept: unknown[] = markdownToAdf(
    'Before\n\n![x](/api/jira/attachments/10012)\n\n![y](https://a.example/y.png)',
    media,
  ).content;

  expect(kept).toEqual([{ type: 'paragraph', content: [text('Before')] }]);
});

test('an image written beside text still saves, as a block of its own', () => {
  const shot = image('5e1f0c2a-uuid', 'shot.png');
  const media = descriptionMedia(doc(shot), jiraImages(attachments));

  const saved: unknown[] = markdownToAdf(
    'Look\n![shot.png](/api/jira/attachments/10010)\nthen *this* ![shot.png](/api/jira/attachments/10010)',
    media,
  ).content;

  expect(saved).toEqual([
    { type: 'paragraph', content: [text('Look')] },
    shot,
    { type: 'paragraph', content: [text('then '), text('this', { type: 'em' })] },
    shot,
  ]);
});

test('the same image laid out twice two ways keeps the description in Jira', () => {
  const wide = { ...image('5e1f0c2a-uuid', 'shot.png'), attrs: { layout: 'full-width' } };

  expect(
    descriptionEdit(doc(image('5e1f0c2a-uuid', 'shot.png'), wide), jiraImages(attachments)),
  ).toEqual({ locked: "Visor can't edit this description without changing how it's laid out." });
});

test('an image Visor can’t tie to one attachment keeps the description in Jira', () => {
  const images = jiraImages(attachments);

  const locked = {
    locked: "Visor can't edit this description without losing its images and attachments.",
  };

  // No attachments read, a shared name, a file that isn't a raster image and a name none has.
  expect(descriptionEdit(doc(image('a', 'shot.png')))).toEqual(locked);
  expect(descriptionEdit(doc(image('a', 'twice.png')), images)).toEqual(locked);
  expect(descriptionEdit(doc(image('a', 'notes.pdf')), images)).toEqual(locked);
  expect(descriptionEdit(doc(image('a', 'gone.png')), images)).toEqual(locked);
  // Files laid out as cards, and an image with a caption, aren't images Markdown can keep.
  expect(
    descriptionEdit(
      doc({ type: 'mediaGroup', content: [image('a', 'shot.png').content[0]] }),
      images,
    ),
  ).toEqual(locked);
  expect(
    descriptionEdit(
      doc({
        ...image('a', 'shot.png'),
        content: [...image('a', 'shot.png').content, { type: 'caption', content: [text('Hi')] }],
      }),
      images,
    ),
  ).toEqual(locked);
});
