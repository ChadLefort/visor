/** Horizontal scroll, in pixels, that one swipe needs before it goes back or forward. */
export const SWIPE_DISTANCE = 140;

/** One two-finger gesture: wheel events until the trackpad goes quiet. */
export type Swipe = { blocked: boolean; total: number; fired: boolean };

/**
 * Adds a wheel event to the gesture. The first event decides whether it is a swipe at all: a mostly
 * vertical scroll, or one `blocked` says to leave alone, like one over code, isn't. A swipe goes
 * back or forward once, when it passes `SWIPE_DISTANCE`; with natural scrolling, moving the fingers
 * right scrolls left, which goes back, as in Chrome.
 */
export const swipeStep = (
  swipe: Swipe | undefined,
  deltaX: number,
  deltaY: number,
  blocked: () => boolean,
): { swipe: Swipe; go?: 'back' | 'forward' } => {
  const current = swipe ?? {
    blocked: Math.abs(deltaY) >= Math.abs(deltaX) || blocked(),
    total: 0,
    fired: false,
  };

  if (current.blocked || current.fired) return { swipe: current };

  const total = current.total + deltaX;

  if (Math.abs(total) < SWIPE_DISTANCE) return { swipe: { ...current, total } };

  return { swipe: { ...current, total, fired: true }, go: total < 0 ? 'back' : 'forward' };
};

export const swipeProgress = (swipe: Swipe | undefined) =>
  swipe && !swipe.blocked ? Math.min(1, Math.abs(swipe.total) / SWIPE_DISTANCE) : 0;
