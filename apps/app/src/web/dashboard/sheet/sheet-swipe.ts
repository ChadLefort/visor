/** iOS keeps this strip at each edge for its own back and forward swipe, so it's left alone. */
const EDGE = 24;

/** How far a finger moves before the gesture says which way it's going. */
const SLOP = 16;

/** A pull this far down the top bar brings the command palette all the way in. */
const PULL_DISTANCE = 72;

export const pullProgress = (dy: number) => Math.min(1, Math.max(0, dy / PULL_DISTANCE));

/** Released, the palette opens once it's most of the way in, or on a quick flick down. */
export const pullOpens = (dy: number, velocity: number) =>
  dy >= PULL_DISTANCE * 0.75 || (dy > 24 && velocity > 0.4);

export type SheetSide = 'left' | 'right';

/** The side sheet's width, as the CSS draws it. */
export const sheetWidth = (viewport: number) => Math.min(370, viewport - 32);

export const startsInside = (x: number, viewport: number) => x > EDGE && x < viewport - EDGE;

/**
 * What a touch turns into once it has moved past the slop: a swipe right opens the left sheet and a
 * swipe left the right one, a pull down the top bar opens the palette, and anything else, like a
 * scroll, is left to the page. Undefined means it hasn't moved far enough to tell.
 */
export const classify = (dx: number, dy: number, onTopbar: boolean) => {
  if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return undefined;

  // Clearly sideways, so a scroll that drifts a little doesn't pull a sheet out.
  if (Math.abs(dx) > Math.abs(dy) * 2) return dx > 0 ? 'left' : 'right';

  return onTopbar && dy > Math.abs(dx) * 2 ? 'palette' : 'none';
};

/** Opens past 40% of the way, or on a quick flick that's got well going. */
export const releaseOpens = (pulled: number, width: number, velocity: number) =>
  pulled > width * 0.4 || (pulled > 72 && velocity > 0.6);
