/** Ref callback setting `data-more-before` and `data-more-after` as a row scrolls sideways, resizes or changes. */
export const markScrollEdges = (row: HTMLElement | null) => {
  if (!row) return;

  const mark = () => {
    row.toggleAttribute('data-more-before', row.scrollLeft > 1);
    row.toggleAttribute('data-more-after', row.scrollLeft + row.clientWidth < row.scrollWidth - 1);
  };

  const changed = new MutationObserver(mark);
  const resized = typeof ResizeObserver === 'function' ? new ResizeObserver(mark) : undefined;

  mark();
  row.addEventListener('scroll', mark, { passive: true });
  changed.observe(row, { childList: true, subtree: true, characterData: true });
  resized?.observe(row);

  return () => {
    row.removeEventListener('scroll', mark);
    changed.disconnect();
    resized?.disconnect();
  };
};
