export const quoteMarkdown = (text: string) =>
  `${text
    .trim()
    .split('\n')
    .map((line) => (line.trim() ? `> ${line}` : '>'))
    .join('\n')}\n\n`;

export const selectedIn = (element: Element | null) => {
  const selection = typeof window === 'undefined' ? null : window.getSelection();
  const text = selection?.toString().trim();

  if (!element || !selection || !text || selection.rangeCount === 0) return undefined;

  return element.contains(selection.getRangeAt(0).commonAncestorContainer) ? text : undefined;
};
