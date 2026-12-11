import type { Element, Nodes, Root } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { fromParse5 } from 'hast-util-from-parse5';
import { toMdast } from 'hast-util-to-mdast';
import { toText } from 'hast-util-to-text';
import { gfmToMarkdown } from 'mdast-util-gfm';
import { toMarkdown } from 'mdast-util-to-markdown';
import { parse } from 'parse5';

const IGNORED = { noscript: () => undefined, object: () => undefined };
const NODES = { comment: () => undefined };

const HIDING_STYLE =
  /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\s*(?:!important\s*)?(?:;|$)/i;

const hidden = ({ properties }: Element) =>
  (properties.hidden !== undefined && properties.hidden !== false) ||
  properties.ariaHidden === 'true' ||
  (typeof properties.style === 'string' && HIDING_STYLE.test(properties.style));

const dropHidden = (node: Root | Element) => {
  node.children = node.children.filter((child) => child.type !== 'element' || !hidden(child));

  for (const child of node.children) if (child.type === 'element') dropHidden(child);
};

const findTitle = (node: Nodes): Element | undefined => {
  if (node.type === 'element' && node.tagName === 'title') return node;

  if (!('children' in node) || (node.type === 'element' && node.tagName === 'svg')) {
    return undefined;
  }

  for (const child of node.children) {
    const title = findTitle(child);

    if (title) return title;
  }

  return undefined;
};

export const plainText = (html: string) => toText(fromHtml(html, { fragment: true })).trim();

export const htmlText = (html: string) => {
  const tree = fromParse5(parse(html));

  if (tree.type !== 'root') return { title: '', text: '' };

  const title = findTitle(tree);

  dropHidden(tree);

  const markdown = toMarkdown(toMdast(tree, { handlers: IGNORED, nodeHandlers: NODES }), {
    bullet: '-',
    extensions: [gfmToMarkdown()],
    handlers: { break: () => '\n' },
  });

  return { title: title ? toText(title).trim() : '', text: markdown.trim() };
};
