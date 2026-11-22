/**
 * Marks which ends of a row that scrolls sideways have more past them (`data-more-before`,
 * `data-more-after`), so it fades only there, and again as it scrolls, resizes or its content
 * changes. A ref callback.
 */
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
