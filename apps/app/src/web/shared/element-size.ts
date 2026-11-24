export const isHeights = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.every((height) => typeof height === 'number' && Number.isFinite(height) && height >= 0);

/** Layout size to the hundredth of a pixel, unaffected by an animation's transform; whole pixels would add up rounding across rows. */
export const sizeOf = (element: Element, side: 'height' | 'width' = 'height') => {
  const laid = Number.parseFloat(getComputedStyle(element)[side]);
  const size = Number.isFinite(laid) ? laid : element.getBoundingClientRect()[side];

  return Math.round(size * 100) / 100;
};

export const observeEach = (observer: ResizeObserver, rows: Iterable<Element>) => {
  observer.disconnect();

  for (const row of rows) observer.observe(row);
};
