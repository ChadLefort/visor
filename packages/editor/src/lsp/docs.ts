import type { EditorView } from '@codemirror/view';
import { fromHtmlIsomorphic } from 'hast-util-from-html-isomorphic';
import { sanitize } from 'hast-util-sanitize';
import type { Schema } from 'hast-util-sanitize';
import { toHtml } from 'hast-util-to-html';

import { colorCode } from '../file-editor/file-syntax';
import { docsBox } from './docs-box';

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

  if (node.type === 'element' && node.tagName === 'a' && node.properties.href) {
    Object.assign(node.properties, { target: '_blank', rel: ['noopener', 'noreferrer'] });
  }

  for (const child of node.children) openOutside(child);
};

/**
 * Docs come from comments in the project and its dependencies, written by anyone, and rendered as
 * HTML, so they go through the sanitizer the app's Markdown uses, with a stricter schema.
 */
export const sanitizeDocs = (html: string) => {
  const tree = sanitize(fromHtmlIsomorphic(html, { fragment: true }), SCHEMA);

  openOutside(tree);

  return toHtml(tree);
};

const fenceLanguage = (code: Element) => /language-(\S+)/.exec(code.className)?.[1];

export const renderDocs = async (view: EditorView, html: string) => {
  const dom = docsBox();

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
