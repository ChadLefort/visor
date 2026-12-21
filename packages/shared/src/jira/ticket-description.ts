import * as z from 'zod/mini';

import { JsonObjectSchema, MAX_PARSE_LENGTH } from '../wire';
import { blockImage } from './jira-attachments';
import type { JiraImages } from './jira-attachments';

type AdfNode = {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: AdfNode[];
};

const AdfDocumentSchema = z.object({
  type: z.literal('doc'),
  version: z.literal(1),
  content: z.array(z.unknown()),
});

const AdfNodeSchema = z.object({
  type: z.string(),
  text: z.optional(z.string()),
  attrs: z.optional(JsonObjectSchema),
  marks: z.optional(
    z
      .array(z.looseObject({ type: z.string(), attrs: z.optional(JsonObjectSchema) }))
      .check(z.maxLength(32)),
  ),
  content: z.optional(z.array(z.unknown())),
});

const adfDocument = (value: unknown) => {
  if (!AdfDocumentSchema.safeParse(value).success) return undefined;

  let remaining = 20_000;
  let characters = 2_000_000;

  const node = (input: unknown, depth: number): AdfNode | undefined => {
    if (--remaining < 0 || depth > 64) return undefined;

    const parsed = AdfNodeSchema.safeParse(input);

    if (!parsed.success || (characters -= parsed.data.text?.length ?? 0) < 0) return undefined;

    const { content, ...rest } = parsed.data;

    if (content === undefined) return rest;

    const children: AdfNode[] = [];

    for (const child of content) {
      const parsedChild = node(child, depth + 1);

      if (!parsedChild) return undefined;

      children.push(parsedChild);
    }

    return { ...rest, content: children };
  };

  return node(value, 0);
};

export type AdfMarkdownOptions = {
  mentions?: boolean;
  media?: JiraImages;
};

// Only what Markdown would read as formatting anywhere in a line, so the text reads as written.
// An underscore inside a word, like snake_case, is left alone, as Markdown does.
const FORMATTING = /[\\`*[\]<~|]|&(?=#?\w+;)|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu;

const escape = (text: string) => text.replace(FORMATTING, String.raw`\$&`);

// What starts a heading, list, quote or underline at the start of a line, after any indent.
const LINE_START = /^([ \t]*)(?:([#>+=-])|(\d{1,9})([.)]))/gm;

const escapeLineStarts = (text: string) =>
  text.replace(LINE_START, (_, indent: string, marker?: string, digits?: string, dot?: string) =>
    marker ? `${indent}\\${marker}` : `${indent}${digits}\\${dot}`,
  );

// Markdown can't tell a person's account from a name; Atlassian ids are like `557058:3f2a…`.
const MENTION_ID = /^[\w:-]{1,128}$/;

const codeFence = (text: string, minimum: number) =>
  '`'.repeat(
    (text.match(/`+/g) ?? []).reduce((length, run) => Math.max(length, run.length + 1), minimum),
  );

const literalText = (node: AdfNode): string =>
  `${node.text ?? ''}${node.content?.map(literalText).join('') ?? ''}`;

// Markdown drops one space from each end of code that has both, and code can't touch its fence.
const inlineCode = (raw: string) => {
  const fence = codeFence(raw, 1);
  const pad = /^`|`$/.test(raw) || (/^ [\s\S]* $/.test(raw) && raw.trim()) ? ' ' : '';

  return `${fence}${pad}${raw}${pad}${fence}`;
};

// Markers can't open after or close before a space, so a run's edge spaces go outside them.
const wrap = (text: string, open: string, close = open) => {
  const [, before = '', inner = '', after = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text) ?? [];

  return inner ? `${before}${open}${inner}${close}${after}` : text;
};

const webLink = (mark: { type: string; attrs?: Record<string, unknown> }) =>
  mark.type === 'link' &&
  typeof mark.attrs?.href === 'string' &&
  /^https?:\/\//i.test(mark.attrs.href)
    ? mark.attrs.href
    : undefined;

// An address's parentheses could end the link early, so one with any goes in angle brackets.
const destination = (href: string) => {
  const address = href.replaceAll(/[\s<>]/g, (character) => encodeURIComponent(character));

  return /[()]/.test(address) ? `<${address}>` : address;
};

const renderText = (node: AdfNode) => {
  const raw = node.text ?? '';
  const marks = new Set(node.marks?.map((mark) => mark.type));
  let text = marks.has('code') ? inlineCode(raw) : escape(raw);

  if (marks.has('strike')) text = wrap(text, '~~');

  if (marks.has('em')) text = wrap(text, '*');

  if (marks.has('strong')) text = wrap(text, '**');

  const href = node.marks?.map(webLink).find(Boolean);

  return href ? wrap(text, '[', `](${destination(href)})`) : text;
};

const sameMarks = (a: AdfNode, b: AdfNode) =>
  JSON.stringify(a.marks ?? []) === JSON.stringify(b.marks ?? []);

// Jira splits text into runs; neighbours with the same marks read as one run in Markdown.
const mergeText = (nodes: AdfNode[]) =>
  nodes.reduce<AdfNode[]>((merged, node) => {
    const last = merged.at(-1);

    if (last?.type === 'text' && node.type === 'text' && sameMarks(last, node)) {
      merged[merged.length - 1] = { ...last, text: `${last.text ?? ''}${node.text ?? ''}` };
    } else merged.push(node);

    return merged;
  }, []);

const renderInline = (node: AdfNode, options: AdfMarkdownOptions) =>
  mergeText(node.content ?? [])
    .map((child) => renderNode(child, options))
    .join('')
    .trim();

const renderMention = (node: AdfNode, options: AdfMarkdownOptions) => {
  const label = typeof node.attrs?.text === 'string' ? node.attrs.text : '';
  const id = node.attrs?.id;

  if (options.mentions && typeof id === 'string' && MENTION_ID.test(id)) {
    return `[${escape(label || '@someone')}](mention:${id})`;
  }

  return escape(label);
};

// A smart link, which Jira draws as a card with the page's title, keeps just its address.
const renderCard = (node: AdfNode) => {
  const url = node.attrs?.url;

  if (typeof url !== 'string') return '';

  return /^https?:\/\/[^\s<>]+$/i.test(url) ? `<${url}>` : escape(url);
};

const renderImage = (node: AdfNode, options: AdfMarkdownOptions) => {
  const image = blockImage(node, options.media);
  const alt = image?.attrs.alt;

  if (!image) return renderChildren(node, options);

  return `![${escape(typeof alt === 'string' ? alt : '')}](${destination(image.src)})\n\n`;
};

const renderCode = (node: AdfNode) => {
  const text = literalText(node);
  const fence = codeFence(text, 3);
  const language = node.attrs?.language;

  return `${fence}${typeof language === 'string' && /^[\w#+.-]{1,40}$/.test(language) ? language : ''}\n${text}\n${fence}\n\n`;
};

const renderList = (node: AdfNode, options: AdfMarkdownOptions) => {
  const start =
    typeof node.attrs?.order === 'number' &&
    Number.isSafeInteger(node.attrs.order) &&
    node.attrs.order > 0
      ? node.attrs.order
      : 1;

  return `${
    node.content
      ?.map((child, index) => {
        const marker = node.type === 'orderedList' ? `${index + start}.` : '-';

        return `${marker} ${renderNode(child, options)
          .trim()
          .replaceAll(/\n(?=.)/g, `\n${' '.repeat(marker.length + 1)}`)}`;
      })
      .join('\n') ?? ''
  }\n\n`;
};

const headingLevel = (node: AdfNode) =>
  typeof node.attrs?.level === 'number' && Number.isFinite(node.attrs.level)
    ? Math.min(6, Math.max(1, Math.trunc(node.attrs.level)))
    : 2;

const LISTS = new Set(['bulletList', 'orderedList']);

const renderItem = (node: AdfNode, options: AdfMarkdownOptions) =>
  (node.content ?? [])
    .map((child) => ({ list: LISTS.has(child.type), text: renderNode(child, options).trim() }))
    .filter((part) => part.text)
    .map((part, index) => (index ? `${part.list ? '\n' : '\n\n'}${part.text}` : part.text))
    .join('');

const renderChildren = (node: AdfNode, options: AdfMarkdownOptions) =>
  node.content?.map((child) => renderNode(child, options)).join('') ?? '';

const renderQuote = (node: AdfNode, options: AdfMarkdownOptions) =>
  `${renderChildren(node, options).trim().replaceAll(/^/gm, '> ')}\n\n`;

// A Markdown cell is one line, so a cell's blocks share it. GFM ends a cell at any pipe, code too.
const renderCell = (node: AdfNode, options: AdfMarkdownOptions) =>
  (node.content ?? [])
    .map((child) => renderNode(child, options).trim())
    .filter(Boolean)
    .join(' ')
    .replaceAll(/\s*\n\s*/g, ' ')
    .replaceAll(/(?<!\\)\|/g, String.raw`\|`);

const tableLine = (cells: string[]) => `| ${cells.join(' | ')} |`;

// A Markdown table always has a header row, so Jira's first row is it, header cells or not.
const renderTable = (node: AdfNode, options: AdfMarkdownOptions) => {
  const rows = (node.content ?? []).map((row) =>
    (row.content ?? []).map((cell) => renderCell(cell, options)),
  );

  const width = Math.max(0, ...rows.map((row) => row.length));

  const [head, ...body] = rows.map((row) =>
    Array.from({ length: width }, (_, at) => row[at] ?? ''),
  );

  if (!head || !width) return '';

  return `${[tableLine(head), tableLine(head.map(() => '---')), ...body.map(tableLine)].join('\n')}\n\n`;
};

const renderTasks = (node: AdfNode, options: AdfMarkdownOptions): string =>
  `${(node.content ?? [])
    .map((item) =>
      item.type === 'taskItem'
        ? `- [${item.attrs?.state === 'DONE' ? 'x' : ' '}] ${renderInline(item, options)}`
        : renderNode(item, options).trim().replaceAll(/^/gm, '  '),
    )
    .join('\n')}\n\n`;

// An expand's title leads its content, which always shows, since Markdown can't fold.
const renderExpand = (node: AdfNode, options: AdfMarkdownOptions) => {
  const title = typeof node.attrs?.title === 'string' ? node.attrs.title.trim() : '';

  return `${title ? `**${escape(title)}**\n\n` : ''}${renderChildren(node, options)}`;
};

// Jira draws a status as a lozenge; inline code is the pill Markdown has.
const renderStatus = (node: AdfNode) =>
  typeof node.attrs?.text === 'string' && node.attrs.text.trim()
    ? inlineCode(node.attrs.text.trim())
    : '';

const renderDate = (node: AdfNode) => {
  const time = Number(node.attrs?.timestamp);

  return Number.isFinite(time) && time > 0 ? new Date(time).toISOString().slice(0, 10) : '';
};

type Render = (node: AdfNode, options: AdfMarkdownOptions) => string;

const RENDERERS: Partial<Record<string, Render>> = {
  text: renderText,
  hardBreak: () => '  \n',
  // Every block ends in a blank line, so this can't read as underlining the one before.
  rule: () => '---\n\n',
  codeBlock: renderCode,
  bulletList: renderList,
  orderedList: renderList,
  // An empty paragraph only spaces Jira's blocks apart, which Markdown's blank lines already do.
  paragraph: (node, options) => {
    const text = renderInline(node, options);

    return text ? `${escapeLineStarts(text)}\n\n` : '';
  },
  listItem: (node, options) => `${renderItem(node, options)}\n\n`,
  // Hashes ending a heading would read as its closing marker.
  heading: (node, options) =>
    `${'#'.repeat(headingLevel(node))} ${renderInline(node, options).replace(/(^|\s)(#+)$/, String.raw`$1\$2`)}\n\n`,
  blockquote: renderQuote,
  // A panel's color and icon have no Markdown; its content reads as a quote.
  panel: renderQuote,
  table: renderTable,
  taskList: renderTasks,
  expand: renderExpand,
  nestedExpand: renderExpand,
  status: renderStatus,
  date: renderDate,
  mention: renderMention,
  emoji: (node) => {
    const { text, shortName } = node.attrs ?? {};

    if (typeof text === 'string') return text;

    return typeof shortName === 'string' ? shortName : '';
  },
  inlineCard: renderCard,
  mediaSingle: renderImage,
};

const CONTAINERS = new Set(['doc']);

const renderNode = (node: AdfNode, options: AdfMarkdownOptions): string => {
  const render = RENDERERS[node.type];

  if (render) return render(node, options);

  const text = `${node.text ? escape(node.text) : ''}${renderChildren(node, options)}`;

  return CONTAINERS.has(node.type) ? `${text}\n\n` : text;
};

export const adfMarkdown = (
  value: unknown,
  options: AdfMarkdownOptions = {},
): string | undefined => {
  const document = adfDocument(value);

  return document && renderNode(document, options).trim();
};

export const ticketDescription = (raw: string): { text: string; raw?: string } => {
  if (raw.length > MAX_PARSE_LENGTH || !raw.trimStart().startsWith('{')) return { text: raw };

  try {
    const text = adfMarkdown(JSON.parse(raw));

    return text === undefined ? { text: raw } : { text, raw };
  } catch {
    return { text: raw };
  }
};
