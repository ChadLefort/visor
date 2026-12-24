import { fromHtmlIsomorphic } from 'hast-util-from-html-isomorphic';

type RootContent = ReturnType<typeof fromHtmlIsomorphic>['children'][number];

type ElementContent = Extract<RootContent, { type: 'element' }>['children'][number];

export type RichTextFormat = 'html' | 'text';

// oxlint-disable-next-line visor/comments -- source calendars' description formats
// Google descriptions are HTML; Home Assistant's and Visor's own are plain text.
export const descriptionFormat = (source: 'pi' | 'home-assistant' | 'google'): RichTextFormat =>
  source === 'google' ? 'html' : 'text';

export type RichNode = RootContent | ElementContent;

const PROTOCOLS = new Set(['https:', 'http:', 'mailto:']);

export const KEPT_TAGS = new Set(['p', 'div', 'ul', 'ol', 'li', 'b', 'strong', 'i', 'em']);

export const DROPPED_TAGS = new Set([
  'script',
  'style',
  'template',
  'noscript',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
  'head',
  'title',
]);

const hasTag = (text: string) => {
  const opens = text.search(/<[a-z]/i);

  return opens >= 0 && text.includes('>', opens);
};

/** Absolute web and mail links only: relative, javascript:, data: and the rest stay text. */
export const linkTarget = (href: unknown) => {
  if (typeof href !== 'string') return undefined;

  try {
    const url = new URL(href);

    return PROTOCOLS.has(url.protocol) ? url : undefined;
  } catch {
    return undefined;
  }
};

// Only what a reader sees: text inside dropped tags, like a link's hidden <style>, never counts.
export const textOf = (node: RichNode): string => {
  if (node.type === 'text') return node.value;

  return node.type === 'element' && !DROPPED_TAGS.has(node.tagName)
    ? node.children.map(textOf).join('')
    : '';
};

const bareAddress = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:(\/\/)?/, '')
    .replace(/^www\./, '');

export const namesPlace = (text: string, place: string) => {
  const bareText = bareAddress(text);
  const barePlace = bareAddress(place);

  return (
    barePlace !== '' &&
    (bareText === barePlace ||
      (bareText.startsWith(barePlace) && '/:?#'.includes(bareText[barePlace.length] ?? '')))
  );
};

/**
 * HTML is parsed inertly (a template in the browser), so nothing in it runs or loads. Google keeps
 * what it was sent, so a description written as plain text, like Visor's, reads as text.
 */
export const parseRichText = (text: string, format: RichTextFormat) => {
  const html = format === 'html' && hasTag(text);

  const nodes: RootContent[] = html
    ? fromHtmlIsomorphic(text, { fragment: true }).children
    : [{ type: 'text', value: text }];

  return { html, nodes };
};

const BLOCKS = new Set(['p', 'div', 'li']);

const listItems = (node: RichNode, marker: (index: number) => string) =>
  node.type === 'element'
    ? node.children
        .filter((child) => child.type === 'element' && child.tagName === 'li')
        .map((item, index) => `${marker(index)}${plainOf([item]).trim()}`)
        .join('\n')
    : '';

const plainOf = (nodes: RichNode[]): string =>
  nodes
    .map((node) => {
      if (node.type === 'text') return node.value.replaceAll(/\s+/g, ' ');

      if (node.type !== 'element' || DROPPED_TAGS.has(node.tagName)) return '';

      if (node.tagName === 'br') return '\n';

      if (node.tagName === 'ul') return `\n${listItems(node, () => '- ')}\n`;

      if (node.tagName === 'ol') return `\n${listItems(node, (index) => `${index + 1}. `)}\n`;

      const inner = plainOf(node.children);

      if (node.tagName === 'a') {
        const url = linkTarget(node.properties.href);
        const text = inner.trim();

        if (!url) return inner;

        return !text || bareAddress(text) === bareAddress(url.href)
          ? url.href
          : `${text} (${url.href})`;
      }

      return BLOCKS.has(node.tagName) ? `\n${inner}\n` : inner;
    })
    .join('');

export const richTextPlain = (text: string, format: RichTextFormat) => {
  const { html, nodes } = parseRichText(text, format);

  if (!html) return text.trim();

  return plainOf(nodes)
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim();
};
