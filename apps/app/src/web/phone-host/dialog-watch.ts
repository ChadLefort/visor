// oxlint-disable-next-line visor/comments -- React Aria portals overlays directly into document.body
/** Hears whether a dialog is open. React Aria draws its overlays into the body, so only the body's own children change. */
export const watchDialogs = (doc: Document, onChange: (open: boolean) => void) => {
  const report = () => onChange(Boolean(doc.querySelector('[role="dialog"]')));
  const observer = new MutationObserver(report);

  observer.observe(doc.body, { childList: true });
  report();

  return () => observer.disconnect();
};
