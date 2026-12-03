const HTML_COMMENT_PATTERN = /<!--[\s\S]*?-->/g;

const HTML_TAG_PATTERN = /<\/?[a-zA-Z][^>]*>/g;

/**
 * Splits on fenced code blocks (```...```) and inline code (`...`) so the
 * HTML-stripping regex never touches code examples. Even indices in the
 * resulting array are prose, odd indices are code.
 */
const CODE_SPLIT_PATTERN = /(```[\s\S]*?```|`[^`\n]*`)/;

export const stripHtml = (content: string): string => {
  if (!content) return content;

  const stripped = content
    .split(CODE_SPLIT_PATTERN)
    .map((part, index) => {
      if (index % 2 !== 0) return part;

      return part.replace(HTML_COMMENT_PATTERN, '').replace(HTML_TAG_PATTERN, '');
    })
    .join('');

  return stripped.replaceAll(/\n{3,}/g, '\n\n');
};
