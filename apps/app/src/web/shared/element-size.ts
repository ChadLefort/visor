/** A list of row heights in px, as one was measured. */
export const isHeights = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.every((height) => typeof height === 'number' && Number.isFinite(height) && height >= 0);

/**
 * How tall, or wide, `element` is laid out, which a transform partway through an animation doesn't
 * change, to the hundredth of a pixel: whole pixels would add up a rounding at every row, and bones
 * laid one after another would end a pixel or two off.
 */
export const sizeOf = (element: Element, side: 'height' | 'width' = 'height') => {
  const laid = Number.parseFloat(getComputedStyle(element)[side]);
  const size = Number.isFinite(laid) ? laid : element.getBoundingClientRect()[side];

  return Math.round(size * 100) / 100;
};

/** Watches each of `rows` for a change of size, and nothing else. */
export const observeEach = (observer: ResizeObserver, rows: Iterable<Element>) => {
  observer.disconnect();

  for (const row of rows) observer.observe(row);
};
