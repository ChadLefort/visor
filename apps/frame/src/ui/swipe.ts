/** How far a finger travels sideways, in CSS pixels, before it counts as a swipe. */
export const SWIPE_PX = 60;

/**
 * Where a finger's travel points as a swipe: 1 for the next (moved left), -1 for the previous
 * (moved right), or nothing when it went too short or mostly up or down.
 */
export const swipeDirection = (dx: number, dy: number): 1 | -1 | undefined => {
  if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return undefined;

  return dx < 0 ? 1 : -1;
};
