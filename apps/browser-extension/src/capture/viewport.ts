export type Viewport = { width: number; height: number; scrollX: number; scrollY: number };

export const sameViewport = (left: Viewport, right: Viewport) =>
  left.width === right.width &&
  left.height === right.height &&
  left.scrollX === right.scrollX &&
  left.scrollY === right.scrollY;
