// Whether an issue's description can be edited as Markdown and saved back without losing anything.
import { blockImage, jiraAttachmentId, type JiraImages } from '@visor/shared/jira-attachments';
import { isRecord, type Raw, record } from '@visor/shared/json-shape';
import { adfMarkdown } from '@visor/shared/ticket-description';

import { type AdfMedia, type AdfNode, isAdfNode, markdownToAdf } from './adf';

// What Markdown has a form for, both ways.
const KEPT = new Set([
  'doc',
  'paragraph',
  'text',
  'hardBreak',
  'heading',
  'bulletList',
  'orderedList',
  'listItem',
  'codeBlock',
  'blockquote',
  'rule',
  'mention',
  'inlineCard',
  'mediaSingle',
]);

const KEPT_MARKS = new Set(['strong', 'em', 'strike', 'code', 'link']);

// What the owner would lose, in their words.
const LOST: Record<string, string> = {
  media: 'images and attachments',
  mediaGroup: 'images and attachments',
  mediaInline: 'images and attachments',
  table: 'tables',
  panel: 'panels',
  expand: 'expand sections',
  nestedExpand: 'expand sections',
  taskList: 'checklists',
  decisionList: 'decisions',
  status: 'status lozenges',
  emoji: 'emoji',
  date: 'dates',
  blockCard: 'link cards',
  embedCard: 'link cards',
  extension: 'macros',
  bodiedExtension: 'macros',
  inlineExtension: 'macros',
  layoutSection: 'columns',
  underline: 'underlined text',
  textColor: 'colored text',
  backgroundColor: 'highlighted text',
  subsup: 'superscript and subscript',
};

const webAddress = (value: unknown) => typeof value === 'string' && /^https?:\/\//i.test(value);

const children = (node: Raw) => (Array.isArray(node.content) ? node.content.filter(isRecord) : []);

const marksOf = (node: Raw) => (Array.isArray(node.marks) ? node.marks.filter(isRecord) : []);

// The attachment an image block shows, which saving puts back as Jira had it. Markdown has no form
// for a caption, so a block holding anything beside its image isn't one the editor can keep.
const imageId = (node: Raw, images: JiraImages | undefined) => {
  const src = children(node).length === 1 ? blockImage(node, images)?.src : undefined;

  return src && jiraAttachmentId(src);
};

// Every kind of content in the document Markdown can't keep, each named once.
const lost = (node: Raw, images: JiraImages | undefined, found = new Set<string>()) => {
  const type = String(node.type);

  if (type === 'mediaSingle') {
    if (!imageId(node, images)) found.add('images and attachments');

    return found;
  }

  if (!KEPT.has(type)) found.add(LOST[type] ?? 'formatting Visor has no Markdown for');

  if (type === 'inlineCard' && !webAddress(record(node.attrs).url))
    found.add('links to non-web addresses');

  for (const mark of marksOf(node)) {
    const kind = String(mark.type);

    if (!KEPT_MARKS.has(kind)) found.add(LOST[kind] ?? 'formatting Visor has no Markdown for');

    if (kind === 'link' && !webAddress(record(mark.attrs).href))
      found.add('links to non-web addresses');
  }

  // A kind Markdown can't keep is named once, not again for what's inside it.
  if (KEPT.has(type)) for (const child of children(node)) lost(child, images, found);

  return found;
};

type Plain = { type: string; attrs?: Raw; text?: string; marks?: string[]; content?: Plain[] };

// The attributes that change what a reader sees. Jira's own ids and a mention's display name, which
// Jira looks up again, are left out.
const keptAttrs = (type: string, attrs: Raw): Raw | undefined => {
  if (type === 'heading') return { level: attrs.level };

  if (type === 'codeBlock' && attrs.language) return { language: attrs.language };

  if (type === 'orderedList' && attrs.order != null && attrs.order !== 1)
    return { order: attrs.order };

  if (type === 'mention') return { id: attrs.id };

  if (type === 'inlineCard') return { url: attrs.url };

  // An image goes back as Jira had it, so all of it counts.
  if (type === 'mediaSingle' || type === 'media') return attrs;

  return undefined;
};

// A web address that is its own link text is just the address, as Markdown writes it either way.
const markNames = (node: Raw) =>
  marksOf(node)
    .filter((mark) => {
      const href = record(mark.attrs).href;

      return !(
        mark.type === 'link' &&
        (href === node.text || href === `http://${String(node.text)}`)
      );
    })
    .map((mark) =>
      mark.type === 'link' ? `link:${String(record(mark.attrs).href)}` : String(mark.type),
    )
    .sort();

const plainInline = (node: Raw): Plain => {
  const type = String(node.type);
  const attrs = keptAttrs(type, record(node.attrs));
  const marks = type === 'text' ? markNames(node) : [];

  return {
    type,
    ...(attrs ? { attrs } : {}),
    ...(type === 'text' ? { text: String(node.text ?? '') } : {}),
    ...(marks.length ? { marks } : {}),
  };
};

const isBreak = (node: Plain | undefined) => node?.type === 'hardBreak';

const trimEdges = (node: Plain, start: boolean, end: boolean) => {
  let text = node.text ?? '';

  if (start) text = text.trimStart();

  if (end) text = text.trimEnd();

  return { ...node, text };
};

// Spaces at the edges of bold, italic or linked text look the same outside it, which is where
// Markdown puts them. Code keeps its own.
const edgeSpaces = (node: Plain): Plain[] => {
  if (node.type !== 'text' || !node.marks || node.marks.includes('code')) return [node];

  const [, before = '', inner = '', after = ''] =
    /^(\s*)([\s\S]*?)(\s*)$/.exec(node.text ?? '') ?? [];

  return [
    { type: 'text', text: before },
    { ...node, text: inner },
    { type: 'text', text: after },
  ].filter((part) => part.text);
};

const mergeRuns = (nodes: Plain[]) =>
  nodes.reduce<Plain[]>((merged, node) => {
    const last = merged.at(-1);

    if (last?.type === 'text' && node.type === 'text' && String(last.marks) === String(node.marks))
      merged[merged.length - 1] = { ...last, text: `${last.text ?? ''}${node.text ?? ''}` };
    else merged.push(node);

    return merged;
  }, []);

// Runs with the same marks are one, and spaces at a line's edges or around a break show as nothing.
const plainLine = (nodes: Raw[]) => {
  const merged = mergeRuns(mergeRuns(nodes.map(plainInline)).flatMap(edgeSpaces));

  while (isBreak(merged[0])) merged.shift();

  while (isBreak(merged.at(-1))) merged.pop();

  return merged
    .map((node, index) =>
      node.type === 'text'
        ? trimEdges(
            node,
            index === 0 || isBreak(merged[index - 1]),
            index === merged.length - 1 || isBreak(merged[index + 1]),
          )
        : node,
    )
    .filter((node) => node.type !== 'text' || node.text);
};

const INLINE_PARENTS = new Set(['paragraph', 'heading']);

// The document as a reader sees it. An empty paragraph only spaces things out, so it isn't kept.
const plain = (node: Raw): Plain[] => {
  const type = String(node.type);
  const attrs = keptAttrs(type, record(node.attrs));

  if (type === 'codeBlock')
    return [
      {
        type,
        ...(attrs ? { attrs } : {}),
        text: children(node)
          .map((child) => String(child.text ?? ''))
          .join(''),
      },
    ];

  const content = INLINE_PARENTS.has(type)
    ? plainLine(children(node))
    : children(node).flatMap(plain);

  if (type === 'paragraph' && !content.length) return [];

  return [{ type, ...(attrs ? { attrs } : {}), ...(content.length ? { content } : {}) }];
};

const same = (a: unknown, b: unknown) =>
  JSON.stringify(plain(record(a))) === JSON.stringify(plain(record(b)));

const and = (items: string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : (items[0] ?? '');

/** The description's images by attachment id, as Jira has them, for saving the Markdown back. */
export const descriptionMedia = (description: unknown, images: JiraImages): AdfMedia => {
  const media = new Map<string, AdfNode>();

  const visit = (node: Raw) => {
    const id = node.type === 'mediaSingle' ? imageId(node, images) : undefined;

    if (id && isAdfNode(node)) media.set(id, node);
    else children(node).forEach(visit);
  };

  visit(record(description));

  return media;
};

export type DescriptionEdit = { markdown: string } | { locked: string };

/**
 * The description as Markdown for the editor, or why Visor can't edit it: it holds something
 * Markdown can't keep, or saving the Markdown back wouldn't give the same document.
 */
export const descriptionEdit = (description: unknown, images?: JiraImages): DescriptionEdit => {
  if (description == null) return { markdown: '' };

  const markdown = adfMarkdown(description, { mentions: true, media: images });

  if (markdown === undefined || !isRecord(description))
    return {
      locked: "Visor can't edit this description, since Jira didn't send it as a document.",
    };

  const missing = [...lost(description, images)];

  if (missing.length)
    return { locked: `Visor can't edit this description without losing its ${and(missing)}.` };

  const media = images ? descriptionMedia(description, images) : undefined;

  if (!same(description, markdownToAdf(markdown, media)))
    return { locked: "Visor can't edit this description without changing how it's laid out." };

  return { markdown };
};
