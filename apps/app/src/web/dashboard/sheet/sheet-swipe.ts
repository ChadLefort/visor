/** iOS keeps this strip at each edge for its own back and forward swipe, so it's left alone. */
const EDGE = 24;

const SLOP = 16;

const PULL_DISTANCE = 72;

export const pullProgress = (dy: number) => Math.min(1, Math.max(0, dy / PULL_DISTANCE));

export const pullOpens = (dy: number, velocity: number) =>
  dy >= PULL_DISTANCE * 0.75 || (dy > 24 && velocity > 0.4);

export type SheetSide = 'left' | 'right';

export const sheetWidth = (viewport: number) => Math.min(370, viewport - 32);

export const startsInside = (x: number, viewport: number) => x > EDGE && x < viewport - EDGE;

export const classify = (dx: number, dy: number, onTopbar: boolean) => {
  if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return undefined;

  // Clearly sideways, so a scroll that drifts a little doesn't pull a sheet out.
  if (Math.abs(dx) > Math.abs(dy) * 2) return dx > 0 ? 'left' : 'right';

  return onTopbar && dy > Math.abs(dx) * 2 ? 'palette' : 'none';
};

export const releaseOpens = (pulled: number, width: number, velocity: number) =>
  pulled > width * 0.4 || (pulled > 72 && velocity > 0.6);
