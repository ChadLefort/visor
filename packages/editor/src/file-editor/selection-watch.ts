/**
 * Hears whether anything on the page is selected. CodeMirror draws a selection as highlight layers,
 * which a read-only file has too, where the page's own text selection stays empty. On a touch screen
 * a read-only file can't take focus, so its layers count focused or not. What it returns stops
 * listening.
 */
export const watchSelection = (doc: Document, onChange: (selected: boolean) => void) => {
  const report = () =>
    onChange(
      !doc.activeElement?.closest('[data-file-editor-comment]') &&
        (Boolean(doc.querySelector('.cm-selectionBackground')) ||
          Boolean(doc.getSelection()?.toString().trim())),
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
