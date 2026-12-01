const canScroll = (node: Element, towards: 'start' | 'end' | undefined) => {
  if (towards === 'start') return node.scrollLeft > 0;

  if (towards === 'end') return Math.ceil(node.scrollLeft + node.clientWidth) < node.scrollWidth;

  return node.scrollWidth > node.clientWidth;
};

// oxlint-disable-next-line visor/comments
// Chrome lets a swipe back through code that is already at its start, so given the way a gesture
// scrolls, only something that can still scroll that way counts. Code and diffs draw inside a shadow
// root, so this takes the composed path rather than parent elements.
export const overSideScroller = (path: readonly EventTarget[], towards?: 'start' | 'end') =>
  path.some(
    (node) =>
      node instanceof Element &&
      node !== document.documentElement &&
      canScroll(node, towards) &&
      /auto|scroll/.test(getComputedStyle(node).overflowX),
  );
