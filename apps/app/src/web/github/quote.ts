// GitHub's quote reply: the comment, or the part of it that's selected, as a Markdown quote that
// a reply goes under.
export const quoteMarkdown = (text: string) =>
  `${text
    .trim()
    .split('\n')
    .map((line) => (line.trim() ? `> ${line}` : '>'))
    .join('\n')}\n\n`;

/** The selected text when the selection sits inside `element`, so a quote takes just that part. */
export const selectedIn = (element: Element | null) => {
  const selection = typeof window === 'undefined' ? null : window.getSelection();
  const text = selection?.toString().trim();

  if (!element || !selection || !text || selection.rangeCount === 0) return undefined;

  return element.contains(selection.getRangeAt(0).commonAncestorContainer) ? text : undefined;
};
