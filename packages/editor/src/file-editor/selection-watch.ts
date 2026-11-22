/**
 * Hears whether anything on the page is selected. CodeMirror draws a selection as highlight layers,
 * which a read-only file has too, where the page's own text selection stays empty. What it returns
 * stops listening.
 */
export const watchSelection = (doc: Document, onChange: (selected: boolean) => void) => {
  const report = () =>
    onChange(
      Boolean(doc.querySelector('.cm-focused .cm-selectionBackground')) ||
        Boolean(doc.getSelection()?.toString().trim()),
    );

  const observer = new MutationObserver(report);

  observer.observe(doc.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
  });
  doc.addEventListener('selectionchange', report);

  return () => {
    observer.disconnect();
    doc.removeEventListener('selectionchange', report);
  };
};
