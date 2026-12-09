export const selectedIn = (element: Element | null) => {
  const selection = typeof window === 'undefined' ? null : window.getSelection();
  const text = selection?.toString().trim();

  if (!element || !selection || !text || selection.rangeCount === 0) return undefined;

  return element.contains(selection.getRangeAt(0).commonAncestorContainer) ? text : undefined;
};
