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

const escape = (text: string) => text.replace(/[\\`*_[\]<>#|~!()+.{}-]/g, '\\$&');

const codeFence = (text: string, minimum: number) =>
  '`'.repeat(
    (text.match(/`+/g) ?? []).reduce((length, run) => Math.max(length, run.length + 1), minimum),
  );

const literalText = (node: AdfNode): string =>
  `${node.text ?? ''}${node.content?.map(literalText).join('') ?? ''}`;

const renderText = (node: AdfNode) => {
  let text = escape(node.text ?? '');

  for (const mark of node.marks ?? []) {
    if (mark.type === 'strong') text = `**${text}**`;

    if (mark.type === 'em') text = `*${text}*`;

    if (mark.type === 'strike') text = `~~${text}~~`;

    if (mark.type === 'code') {
      const raw = node.text ?? '';
      const fence = codeFence(raw, 1);

      text = `${fence} ${raw} ${fence}`;
    }

    if (
      mark.type === 'link' &&
      typeof mark.attrs?.href === 'string' &&
      /^https?:\/\//i.test(mark.attrs.href)
    )
      text = `[${text}](${mark.attrs.href.replace(/[\s()<>]/g, (character) => encodeURIComponent(character))})`;
  }

  return text;
};

const renderList = (node: AdfNode) => {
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

        return `${marker} ${renderNode(child)
          .trim()
          .replace(/\n/g, `\n${' '.repeat(marker.length + 1)}`)}`;
      })
      .join('\n') ?? ''
  }\n\n`;
};

const renderNode = (node: AdfNode): string => {
  const children = () => node.content?.map(renderNode).join('') ?? '';

  if (node.type === 'text') return renderText(node);

  if (node.type === 'hardBreak') return '  \n';

  if (node.type === 'rule') return '\n---\n\n';

  if (node.type === 'codeBlock') {
    const text = literalText(node);
    const fence = codeFence(text, 3);

    return `${fence}\n${text}\n${fence}\n\n`;
  }

  if (node.type === 'bulletList' || node.type === 'orderedList') return renderList(node);

  if (node.type === 'heading') {
    const level =
      typeof node.attrs?.level === 'number' && Number.isFinite(node.attrs.level)
        ? Math.min(6, Math.max(1, Math.trunc(node.attrs.level)))
        : 2;

    return `${'#'.repeat(level)} ${children()}\n\n`;
  }

  if (node.type === 'blockquote') return `${children().trim().replace(/^/gm, '> ')}\n\n`;

  if (node.type === 'mention' && typeof node.attrs?.text === 'string')
    return escape(node.attrs.text);

  const text = `${node.text ? escape(node.text) : ''}${children()}`;

  return ['doc', 'paragraph', 'listItem', 'panel', 'tableRow', 'tableCell', 'tableHeader'].includes(
    node.type,
  )
    ? `${text}\n\n`
    : text;
};

export const adfMarkdown = (value: unknown): string | undefined =>
  adfDocument(value) ? renderNode(value).trim() : undefined;

export const ticketDescription = (raw: string): { text: string; raw?: string } => {
  if (raw.length > MAX_PARSE_LENGTH || !raw.trimStart().startsWith('{')) return { text: raw };

  try {
    const text = adfMarkdown(JSON.parse(raw));

    return text === undefined ? { text: raw } : { text, raw };
  } catch {
    return { text: raw };
  }
};
