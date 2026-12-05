const scrollEdges = (element: HTMLElement | null, axis: 'x' | 'y') => {
  if (!element) return;

  const mark = () => {
    const start = axis === 'x' ? element.scrollLeft : element.scrollTop;
    const size = axis === 'x' ? element.clientWidth : element.clientHeight;
    const total = axis === 'x' ? element.scrollWidth : element.scrollHeight;

    element.toggleAttribute('data-more-before', start > 1);
    element.toggleAttribute('data-more-after', start + size < total - 1);
  };

  const changed = new MutationObserver(mark);
  const resized = typeof ResizeObserver === 'function' ? new ResizeObserver(mark) : undefined;

  mark();
  element.addEventListener('scroll', mark, { passive: true });
  changed.observe(element, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['hidden', 'data-expanded', 'open'],
  });
  resized?.observe(element);

  return () => {
    element.removeEventListener('scroll', mark);
    changed.disconnect();
    resized?.disconnect();
  };
};

export const markScrollEdges = (row: HTMLElement | null) => scrollEdges(row, 'x');

export const markVerticalScrollEdges = (list: HTMLElement | null) => scrollEdges(list, 'y');
