import type { EditorView } from '@codemirror/view';
import { fromHtmlIsomorphic } from 'hast-util-from-html-isomorphic';
import { sanitize, type Schema } from 'hast-util-sanitize';
import { toHtml } from 'hast-util-to-html';

import { colorCode } from '../file-editor/file-syntax';

// Plain formatting only. A link keeps an http or https address, and anything else is unwrapped
// to its contents, or dropped along with them for scripts and styles.
const SCHEMA: Schema = {
  tagNames: [
    'a',
    'blockquote',
    'br',
    'code',
    'em',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'hr',
    'i',
    'li',
    'ol',
    'p',
    'pre',
    'span',
    'strong',
    'ul',
  ],
  attributes: { '*': ['className'], a: [['href', /^https?:/i]] },
  protocols: { href: ['http', 'https'] },
  strip: ['script', 'style'],
};

type DocsNode = ReturnType<typeof sanitize>;

const openOutside = (node: DocsNode) => {
  if (node.type !== 'root' && node.type !== 'element') return;

  // Out of the app, which a link in the same window would replace.
  if (node.type === 'element' && node.tagName === 'a' && node.properties.href)
    Object.assign(node.properties, { target: '_blank', rel: ['noopener', 'noreferrer'] });

  for (const child of node.children) openOutside(child);
};

/**
 * Docs come from comments in the project and its dependencies, written by anyone, and rendered as
 * HTML, so they go through the same sanitizer as the app's Markdown.
 */
export const sanitizeDocs = (html: string) => {
  const tree = sanitize(fromHtmlIsomorphic(html, { fragment: true }), SCHEMA);

  openOutside(tree);

  return toHtml(tree);
};

const fenceLanguage = (code: Element) => /language-(\S+)/.exec(code.className)?.[1];

/** Sanitized docs as a tooltip's content, with their code colored like the file. */
export const renderDocs = async (view: EditorView, html: string) => {
  const dom = document.createElement('div');

  dom.className = 'cm-lsp-documentation';
  dom.innerHTML = html;

  await Promise.all(
    [...dom.querySelectorAll('pre code')].map((code) => {
      // Line breaks can come as tags, depending on which way the Markdown went.
      for (const br of code.querySelectorAll('br')) br.replaceWith('\n');

      return colorCode(view, code, fenceLanguage(code));
    }),
  );

  return dom;
};
