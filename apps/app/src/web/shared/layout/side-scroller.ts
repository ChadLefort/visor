// Whether an event's composed path runs through something that scrolls sideways, like a line of
// code, which a sideways gesture should scroll instead. Code and diffs draw inside a shadow root, so
// this takes the composed path rather than parent elements. It reads layout, so gestures ask only
// once they turn sideways.
export const overSideScroller = (path: readonly EventTarget[]) =>
  path.some(
    (node) =>
      node instanceof Element &&
      node !== document.documentElement &&
      node.scrollWidth > node.clientWidth &&
      /auto|scroll/.test(getComputedStyle(node).overflowX),
  );
