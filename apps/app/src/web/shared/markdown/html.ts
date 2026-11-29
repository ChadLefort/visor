import type { ParseOptions } from '@tanstack/markdown';
import { renderHtml } from '@tanstack/markdown/html';
import { fromHtmlIsomorphic } from 'hast-util-from-html-isomorphic';
import { defaultSchema, sanitize } from 'hast-util-sanitize';
import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import type { Components } from 'hast-util-to-jsx-runtime';
import type { ReactNode } from 'react';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import type { JSX as Jsx } from 'react/jsx-runtime';

declare global {
  namespace JSX {
    type ElementClass = Jsx.ElementClass;
    type Element = Jsx.Element;
    type IntrinsicElements = Jsx.IntrinsicElements;
  }
}

const { source: _source, ...attributes } = defaultSchema.attributes ?? {};

// GitHub's own rules, with links held to what `safeUrl` allows for Markdown ones. A picture's
// `<source srcset>` would load an image around `MarkdownImage` and its policy, so only its `<img>` stays.
const SCHEMA = {
  ...defaultSchema,
  tagNames: defaultSchema.tagNames?.filter((name) => name !== 'source'),
  attributes,
  protocols: { ...defaultSchema.protocols, href: ['http', 'https', 'mailto'] },
};

/**
 * GitHub text mixes HTML into its Markdown, and a tag can open in one block and close in another,
 * so the whole text renders to HTML first. That's parsed inertly (a template in the browser),
 * sanitized and only then turned into React elements, never set as HTML.
 */
export const sanitizedHtml = (
  text: string,
  options: ParseOptions,
  components: Partial<Components>,
): ReactNode =>
  toJsxRuntime(
    sanitize(fromHtmlIsomorphic(renderHtml(text, options), { fragment: true }), SCHEMA),
    { Fragment, jsx, jsxs, components },
  );
