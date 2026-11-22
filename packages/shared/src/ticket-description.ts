import { blockImage, type JiraImages } from './jira-attachments';
import { isRecord, MAX_PARSE_LENGTH } from './json-shape';

type AdfNode = {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: AdfNode[];
};

const adfDocument = (value: unknown): value is AdfNode => {
  if (
    !isRecord(value) ||
    value.type !== 'doc' ||
    value.version !== 1 ||
    !Array.isArray(value.content)
  )
    return false;

  let remaining = 20000;
  let characters = 2_000_000;

  const node = (input: unknown, depth: number): boolean => {
    if (--remaining < 0 || depth > 64 || !isRecord(input) || typeof input.type !== 'string')
      return false;

    if (input.text !== undefined && typeof input.text !== 'string') return false;

    if (typeof input.text === 'string' && (characters -= input.text.length) < 0) return false;

    if (input.attrs !== undefined && !isRecord(input.attrs)) return false;

    if (
      input.marks !== undefined &&
      (!Array.isArray(input.marks) ||
        input.marks.length > 32 ||
        !input.marks.every(
          (mark: unknown) =>
            isRecord(mark) &&
            typeof mark.type === 'string' &&
            (mark.attrs === undefined || isRecord(mark.attrs)),
        ))
    )
      return false;

    return (
      input.content === undefined ||
      (Array.isArray(input.content) &&
        input.content.every((child: unknown) => node(child, depth + 1)))
    );
  };

  return node(value, 0);
};

/**
 * `mentions` writes each mention as `[@Name](mention:id)`, which keeps who it names for an edit.
 * `media` gives the address of a media node's image; without it, or without one, it's left out.
 */
export type AdfMarkdownOptions = {
  mentions?: boolean;
  media?: JiraImages;
};

// Only what Markdown would read as formatting anywhere in a line, so the text reads as written.
// An underscore inside a word, like snake_case, is left alone, as Markdown does.
const FORMATTING = /[\\`*[\]<~|]|&(?=#?\w+;)|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu;

const escape = (text: string) => text.replace(FORMATTING, '\\$&');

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
  const address = href.replace(/[\s<>]/g, (character) => encodeURIComponent(character));

  return /[()]/.test(address) ? `<${address}>` : address;
};

// Code sits inside the other marks, and a link outside them all.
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

    if (last?.type === 'text' && node.type === 'text' && sameMarks(last, node))
      merged[merged.length - 1] = { ...last, text: `${last.text ?? ''}${node.text ?? ''}` };
    else merged.push(node);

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

  if (options.mentions && typeof id === 'string' && MENTION_ID.test(id))
    return `[${escape(label || '@someone')}](mention:${id})`;

  return escape(label);
};

// A smart link, which Jira draws as a card with the page's title, keeps just its address.
const renderCard = (node: AdfNode) => {
  const url = node.attrs?.url;

  if (typeof url !== 'string') return '';

  return /^https?:\/\/[^\s<>]+$/i.test(url) ? `<${url}>` : escape(url);
};

// An image on its own line, as Jira lays one out.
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
          .replace(/\n(?=.)/g, `\n${' '.repeat(marker.length + 1)}`)}`;
      })
      .join('\n') ?? ''
  }\n\n`;
};

const headingLevel = (node: AdfNode) =>
  typeof node.attrs?.level === 'number' && Number.isFinite(node.attrs.level)
    ? Math.min(6, Math.max(1, Math.trunc(node.attrs.level)))
    : 2;

const LISTS = new Set(['bulletList', 'orderedList']);

// A list right under an item's text stays tight against it, as people write nested lists.
const renderItem = (node: AdfNode, options: AdfMarkdownOptions) =>
  (node.content ?? [])
    .map((child) => ({ list: LISTS.has(child.type), text: renderNode(child, options).trim() }))
    .filter((part) => part.text)
    .map((part, index) => (index ? `${part.list ? '\n' : '\n\n'}${part.text}` : part.text))
    .join('');

const renderChildren = (node: AdfNode, options: AdfMarkdownOptions) =>
  node.content?.map((child) => renderNode(child, options)).join('') ?? '';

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
    `${'#'.repeat(headingLevel(node))} ${renderInline(node, options).replace(/(^|\s)(#+)$/, '$1\\$2')}\n\n`,
  blockquote: (node, options) => `${renderChildren(node, options).trim().replace(/^/gm, '> ')}\n\n`,
  mention: renderMention,
  emoji: (node) => {
    const { text, shortName } = node.attrs ?? {};

    if (typeof text === 'string') return text;

    return typeof shortName === 'string' ? shortName : '';
  },
  inlineCard: renderCard,
  mediaSingle: renderImage,
};

// Blocks Markdown has no form for still keep their text, a paragraph each.
const CONTAINERS = new Set(['doc', 'panel', 'tableRow', 'tableCell', 'tableHeader']);

const renderNode = (node: AdfNode, options: AdfMarkdownOptions): string => {
  const render = RENDERERS[node.type];

  if (render) return render(node, options);

  const text = `${node.text ? escape(node.text) : ''}${renderChildren(node, options)}`;

  return CONTAINERS.has(node.type) ? `${text}\n\n` : text;
};

export const adfMarkdown = (
  value: unknown,
  options: AdfMarkdownOptions = {},
): string | undefined => (adfDocument(value) ? renderNode(value, options).trim() : undefined);

export const ticketDescription = (raw: string): { text: string; raw?: string } => {
  if (raw.length > MAX_PARSE_LENGTH || !raw.trimStart().startsWith('{')) return { text: raw };

  try {
    const text = adfMarkdown(JSON.parse(raw));

    return text === undefined ? { text: raw } : { text, raw };
  } catch {
    return { text: raw };
  }
};
