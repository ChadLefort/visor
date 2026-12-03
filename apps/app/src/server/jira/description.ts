import { blockImage, jiraAttachmentId } from '@visor/shared/jira/jira-attachments';
import type { JiraImages } from '@visor/shared/jira/jira-attachments';
import { adfMarkdown } from '@visor/shared/jira/ticket-description';
import { JsonObjectSchema, looseList, ObjectOrEmptySchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { AdfNodeSchema, markdownToAdf } from './adf';
import type { AdfMedia, AdfNode } from './adf';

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

type AdfRecord = z.output<typeof JsonObjectSchema>;

const ObjectsSchema = z.pipe(
  looseList(z.unknown()),
  z.transform((items) =>
    items.flatMap((item) => {
      const object = JsonObjectSchema.safeParse(item);

      return object.success ? [object.data] : [];
    }),
  ),
);

const children = (node: AdfRecord) => ObjectsSchema.parse(node.content);

const marksOf = (node: AdfRecord) => ObjectsSchema.parse(node.marks);

// The attachment an image block shows, which saving puts back as Jira had it. Markdown has no form
// for a caption, so a block holding anything beside its image isn't one the editor can keep.
const imageId = (node: AdfRecord, images: JiraImages | undefined) => {
  const src = children(node).length === 1 ? blockImage(node, images)?.src : undefined;

  return src && jiraAttachmentId(src);
};

const lost = (node: AdfRecord, images: JiraImages | undefined, found = new Set<string>()) => {
  const type = String(node.type);

  if (type === 'mediaSingle') {
    if (!imageId(node, images)) found.add('images and attachments');

    return found;
  }

  if (!KEPT.has(type)) found.add(LOST[type] ?? 'formatting Visor has no Markdown for');

  if (type === 'inlineCard' && !webAddress(ObjectOrEmptySchema.parse(node.attrs).url)) {
    found.add('links to non-web addresses');
  }

  for (const mark of marksOf(node)) {
    const kind = String(mark.type);

    if (!KEPT_MARKS.has(kind)) found.add(LOST[kind] ?? 'formatting Visor has no Markdown for');

    if (kind === 'link' && !webAddress(ObjectOrEmptySchema.parse(mark.attrs).href)) {
      found.add('links to non-web addresses');
    }
  }

  if (KEPT.has(type)) for (const child of children(node)) lost(child, images, found);

  return found;
};

type Plain = {
  type: string;
  attrs?: AdfRecord;
  text?: string;
  marks?: string[];
  content?: Plain[];
};

// The attributes that change what a reader sees. Jira's own ids and a mention's display name, which
// Jira looks up again, are left out.
const keptAttrs = (type: string, attrs: AdfRecord): AdfRecord | undefined => {
  if (type === 'heading') return { level: attrs.level };

  if (type === 'codeBlock' && attrs.language) return { language: attrs.language };

  if (
    type === 'orderedList' &&
    attrs.order !== null &&
    attrs.order !== undefined &&
    attrs.order !== 1
  ) {
    return { order: attrs.order };
  }

  if (type === 'mention') return { id: attrs.id };

  if (type === 'inlineCard') return { url: attrs.url };

  if (type === 'mediaSingle' || type === 'media') return attrs;

  return undefined;
};

// A web address that is its own link text is just the address, as Markdown writes it either way.
const markNames = (node: AdfRecord) =>
  marksOf(node)
    .filter((mark) => {
      const href = ObjectOrEmptySchema.parse(mark.attrs).href;

      return !(
        mark.type === 'link' &&
        (href === node.text || href === `http://${String(node.text)}`)
      );
    })
    .map((mark) =>
      mark.type === 'link'
        ? `link:${String(ObjectOrEmptySchema.parse(mark.attrs).href)}`
        : String(mark.type),
    )
    .sort();

const plainInline = (node: AdfRecord): Plain => {
  const type = String(node.type);
  const attrs = keptAttrs(type, ObjectOrEmptySchema.parse(node.attrs));
  const marks = type === 'text' ? markNames(node) : [];

  return {
    type,
    ...(attrs ? { attrs } : {}),
    ...(type === 'text' ? { text: typeof node.text === 'string' ? node.text : '' } : {}),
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

    if (
      last?.type === 'text' &&
      node.type === 'text' &&
      String(last.marks) === String(node.marks)
    ) {
      merged[merged.length - 1] = { ...last, text: `${last.text ?? ''}${node.text ?? ''}` };
    } else merged.push(node);

    return merged;
  }, []);

// Runs with the same marks are one, and spaces at a line's edges or around a break show as nothing.
const plainLine = (nodes: AdfRecord[]) => {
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

const plain = (node: AdfRecord): Plain[] => {
  const type = String(node.type);
  const attrs = keptAttrs(type, ObjectOrEmptySchema.parse(node.attrs));

  if (type === 'codeBlock') {
    return [
      {
        type,
        ...(attrs ? { attrs } : {}),
        text: children(node)
          .map((child) => (typeof child.text === 'string' ? child.text : ''))
          .join(''),
      },
    ];
  }

  const content = INLINE_PARENTS.has(type)
    ? plainLine(children(node))
    : children(node).flatMap(plain);

  if (type === 'paragraph' && !content.length) return [];

  return [{ type, ...(attrs ? { attrs } : {}), ...(content.length ? { content } : {}) }];
};

const same = (a: unknown, b: unknown) =>
  JSON.stringify(plain(ObjectOrEmptySchema.parse(a))) ===
  JSON.stringify(plain(ObjectOrEmptySchema.parse(b)));

const and = (items: string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : (items[0] ?? '');

export const descriptionMedia = (description: unknown, images: JiraImages): AdfMedia => {
  const media = new Map<string, AdfNode>();

  const visit = (node: AdfRecord) => {
    const id = node.type === 'mediaSingle' ? imageId(node, images) : undefined;
    const adf = AdfNodeSchema.safeParse(node);

    if (id && adf.success) media.set(id, adf.data);
    else children(node).forEach(visit);
  };

  visit(ObjectOrEmptySchema.parse(description));

  return media;
};

export type DescriptionEdit = { markdown: string } | { locked: string };

export const descriptionEdit = (description: unknown, images?: JiraImages): DescriptionEdit => {
  if (description === null || description === undefined) return { markdown: '' };

  const markdown = adfMarkdown(description, { mentions: true, media: images });
  const document = JsonObjectSchema.safeParse(description);

  if (markdown === undefined || !document.success) {
    return {
      locked: "Visor can't edit this description, since Jira didn't send it as a document.",
    };
  }

  const missing = [...lost(document.data, images)];

  if (missing.length) {
    return { locked: `Visor can't edit this description without losing its ${and(missing)}.` };
  }

  const media = images ? descriptionMedia(description, images) : undefined;

  if (!same(description, markdownToAdf(markdown, media))) {
    return { locked: "Visor can't edit this description without changing how it's laid out." };
  }

  return { markdown };
};
