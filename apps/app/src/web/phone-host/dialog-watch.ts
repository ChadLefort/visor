// oxlint-disable-next-line visor/comments -- React Aria draws its overlays straight into the body, so only the body's own children change
export const watchDialogs = (doc: Document, onChange: (open: boolean) => void) => {
  const report = () => onChange(Boolean(doc.querySelector('[role="dialog"]')));
  const observer = new MutationObserver(report);

  observer.observe(doc.body, { childList: true });
  report();

  return () => observer.disconnect();
};
