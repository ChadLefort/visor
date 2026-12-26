import { PANE_GAP } from './pane-gap';
import { leastAlong } from './pane-tree';
import type { PaneAxis, PaneNode, PaneSide, PaneSplit } from './pane-tree';
import { PANE_LIMITS } from './window-panes';

export type PaneFrame = { x: number; y: number; width: number; height: number };

export type PaneDivider = {
  path: readonly number[];
  index: number;
  axis: PaneAxis;
  frame: PaneFrame;
  start: number;
  end: number;
  leastLeading: number;
  leastTrailing: number;
};

export type PaneFrames = { panes: Record<string, PaneFrame>; dividers: PaneDivider[] };

export const DIVIDER_STEP = 0.05;

// oxlint-disable-next-line visor/comments -- rounding each width alone would drift by pixels
const edges = ({ axis, shares }: PaneSplit, bounds: PaneFrame) => {
  const origin = axis === 'row' ? bounds.x : bounds.y;
  const length = axis === 'row' ? bounds.width : bounds.height;
  const room = length - PANE_GAP * (shares.length - 1);
  let taken = 0;

  return shares.map((share, index) => {
    const start = Math.round(origin + taken * room) + PANE_GAP * index;

    taken += share;

    const last = index === shares.length - 1;
    const end = last ? origin + room : Math.round(origin + taken * room);

    return { start, end: end + PANE_GAP * index };
  });
};

const slice = (axis: PaneAxis, bounds: PaneFrame, start: number, length: number): PaneFrame =>
  axis === 'row'
    ? { x: start, y: bounds.y, width: length, height: bounds.height }
    : { x: bounds.x, y: start, width: bounds.width, height: length };

const place = (node: PaneNode, bounds: PaneFrame, path: readonly number[], into: PaneFrames) => {
  if (typeof node === 'string') {
    into.panes[node] = bounds;

    return;
  }

  const { axis, children } = node;
  const spans = edges(node, bounds);
  const least = axis === 'row' ? PANE_LIMITS.minWidth : PANE_LIMITS.minHeight;

  for (const [index, child] of children.entries()) {
    const span = spans[index];

    if (!span) continue;

    const frame = slice(axis, bounds, span.start, span.end - span.start);

    place(child, frame, [...path, index], into);

    const next = children[index + 1];
    const after = spans[index + 1];

    if (next === undefined || !after) continue;

    into.dividers.push({
      path,
      index,
      axis,
      frame: slice(axis, bounds, span.end, PANE_GAP),
      start: span.start,
      end: after.end,
      leastLeading: leastAlong(child, axis, PANE_GAP, least),
      leastTrailing: leastAlong(next, axis, PANE_GAP, least),
    });
  }
};

export const paneFrames = (root: PaneNode, bounds: PaneFrame): PaneFrames => {
  const frames: PaneFrames = { panes: {}, dividers: [] };

  place(root, bounds, [], frames);

  return frames;
};

export const dividerMiddle = ({ axis, frame }: PaneDivider) =>
  axis === 'row' ? frame.x + frame.width / 2 : frame.y + frame.height / 2;

export const dividerShare = (divider: PaneDivider, position: number) => {
  const room = divider.end - divider.start - PANE_GAP;

  if (room <= 0) return 0.5;

  const low = Math.min(divider.leastLeading / room, 0.5);
  const high = Math.max(1 - divider.leastTrailing / room, 0.5);

  return Math.min(Math.max((position - PANE_GAP / 2 - divider.start) / room, low), high);
};

export const dividerPosition = (divider: PaneDivider, share: number) =>
  divider.start + PANE_GAP / 2 + (divider.end - divider.start - PANE_GAP) * share;

const gapTo = (from: PaneFrame, to: PaneFrame, side: PaneSide) => {
  if (side === 'left') return from.x - (to.x + to.width);

  if (side === 'right') return to.x - (from.x + from.width);

  if (side === 'up') return from.y - (to.y + to.height);

  return to.y - (from.y + from.height);
};

const sharedEdge = (from: PaneFrame, to: PaneFrame, side: PaneSide) =>
  side === 'left' || side === 'right'
    ? Math.min(from.y + from.height, to.y + to.height) - Math.max(from.y, to.y)
    : Math.min(from.x + from.width, to.x + to.width) - Math.max(from.x, to.x);

export const neighbor = (
  frames: Record<string, PaneFrame>,
  pane: string,
  side: PaneSide,
  recent: readonly string[],
): string | undefined => {
  const from = frames[pane];

  if (!from) return undefined;

  const reach = Object.entries(frames).flatMap(([id, frame]) => {
    const distance = gapTo(from, frame, side);
    const shared = sharedEdge(from, frame, side);

    if (id === pane || distance <= -1 || shared <= 0) return [];

    const age = recent.indexOf(id);
    const start = side === 'left' || side === 'right' ? frame.y : frame.x;

    return [{ id, distance, shared, age: age < 0 ? Number.MAX_SAFE_INTEGER : age, start }];
  });

  const nearest = Math.min(...reach.map(({ distance }) => distance));

  return reach
    .filter(({ distance }) => distance - nearest < 1)
    .toSorted((a, b) => b.shared - a.shared || a.age - b.age || a.start - b.start)[0]?.id;
};
