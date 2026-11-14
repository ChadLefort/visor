/** Matches HTML comments like `<!-- Sticky Pull Request Comment -->`, including multi-line. */
const HTML_COMMENT_PATTERN = /<!--[\s\S]*?-->/g;

/**
 * Matches HTML tags like <tag>, <tag attr="..">, </tag> but not bare `<3` or `a < b`.
 * Tags must start with a letter after the `<` or `</`.
 */
const HTML_TAG_PATTERN = /<\/?[a-zA-Z][^>]*>/g;

/**
 * Splits on fenced code blocks (```...```) and inline code (`...`) so the
 * HTML-stripping regex never touches code examples. Even indices in the
 * resulting array are prose, odd indices are code.
 */
const CODE_SPLIT_PATTERN = /(```[\s\S]*?```|`[^`\n]*`)/;

/**
 * Strips HTML tags and HTML comments from markdown content while preserving
 * fenced/inline code blocks. Useful when rendering GitHub-flavored markdown in
 * contexts that can't display raw HTML (e.g. opentui's `<markdown>` component,
 * which passes HTML through as text). Also drops the sticky-comment metadata
 * blocks that GitHub bots leave behind.
 */
export const stripHtml = (content: string): string => {
  if (!content) return content;

  const stripped = content
    .split(CODE_SPLIT_PATTERN)
    .map((part, index) => {
      if (index % 2 !== 0) return part;

      return part.replace(HTML_COMMENT_PATTERN, '').replace(HTML_TAG_PATTERN, '');
    })
    .join('');

  return stripped.replace(/\n{3,}/g, '\n\n');
};
