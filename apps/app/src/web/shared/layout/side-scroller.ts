const canScroll = (node: Element, towards: 'start' | 'end' | undefined) => {
  if (towards === 'start') return node.scrollLeft > 0;

  if (towards === 'end') return Math.ceil(node.scrollLeft + node.clientWidth) < node.scrollWidth;

  return node.scrollWidth > node.clientWidth;
};

// oxlint-disable-next-line visor/comments
// Chrome turns a sideways swipe over code already at its start into Back, so only a scroller that
// can still move that way counts. Code and diffs render in shadow roots, hence the composed path.
export const overSideScroller = (path: readonly EventTarget[], towards?: 'start' | 'end') =>
  path.some(
    (node) =>
      node instanceof Element &&
      node !== document.documentElement &&
      canScroll(node, towards) &&
      /auto|scroll/.test(getComputedStyle(node).overflowX),
  );
