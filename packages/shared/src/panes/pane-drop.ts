import { paneFrames } from './pane-frames';
import type { PaneFrame } from './pane-frames';
import { splitEdge, splitPane } from './pane-layout';
import type { PaneLayout } from './pane-layout';
import { leaves } from './pane-tree';
import type { PaneSide } from './pane-tree';
import { PANE_LIMITS } from './window-panes';

type PanePoint = { x: number; y: number };

export type PaneDropTarget =
  | { kind: 'beside'; pane: string; side: PaneSide }
  | { kind: 'onto'; pane: string }
  | { kind: 'along'; side: PaneSide };

export type PaneDrop = { target: PaneDropTarget; lit: PaneFrame; full: boolean };

const EDGE_REACH = 24;
const ZONE_DEPTH = { min: 56, max: 220 };

// oxlint-disable-next-line visor/comments -- pane ids are hex, so this can't be a real pane's
const PROBE = 'probe';

const holds = ({ x, y, width, height }: PaneFrame, point: PanePoint) =>
  point.x >= x && point.x < x + width && point.y >= y && point.y < y + height;

const nearestSide = (point: PanePoint, frame: PaneFrame, reach: (length: number) => number) =>
  [
    { side: 'left' as const, gap: point.x - frame.x, length: frame.width },
    { side: 'right' as const, gap: frame.x + frame.width - point.x, length: frame.width },
    { side: 'up' as const, gap: point.y - frame.y, length: frame.height },
    { side: 'down' as const, gap: frame.y + frame.height - point.y, length: frame.height },
  ]
    .filter(({ gap, length }) => gap < reach(length))
    .toSorted((a, b) => a.gap - b.gap)[0]?.side;

const distance = ({ x, y }: PanePoint, frame: PaneFrame) => {
  const across = Math.max(frame.x - x, 0, x - (frame.x + frame.width));
  const down = Math.max(frame.y - y, 0, y - (frame.y + frame.height));

  return across * across + down * down;
};

const zone = (length: number) => Math.min(Math.max(length / 4, ZONE_DEPTH.min), ZONE_DEPTH.max);

const along = (layout: PaneLayout, side: PaneSide, bounds: PaneFrame): PaneDrop | undefined => {
  const next = splitEdge(layout, side, PROBE, bounds);
  const lit = next && paneFrames(next.root, bounds).panes[PROBE];

  return lit && { target: { kind: 'along', side }, lit, full: false };
};

const within = (point: PanePoint, layout: PaneLayout, bounds: PaneFrame): PaneDrop | undefined => {
  const frames = paneFrames(layout.root, bounds).panes;

  const [nearest] = Object.entries(frames).toSorted(
    ([, a], [, b]) => distance(point, a) - distance(point, b),
  );

  if (!nearest) return undefined;

  const [pane, frame] = nearest;
  const side = nearestSide(point, frame, zone);
  const onto = { target: { kind: 'onto' as const, pane }, lit: frame, full: false };

  if (!side) return onto;

  const next = splitPane(layout, pane, side, PROBE, bounds);
  const lit = next && paneFrames(next.root, bounds).panes[PROBE];

  return lit
    ? { target: { kind: 'beside', pane, side }, lit, full: false }
    : { ...onto, full: leaves(layout.root).length >= PANE_LIMITS.panes };
};

export const findDrop = (
  point: PanePoint,
  layout: PaneLayout,
  bounds: PaneFrame,
): PaneDrop | undefined => {
  if (!holds(bounds, point)) return undefined;

  if (layout.maximized) {
    return { target: { kind: 'onto', pane: layout.maximized }, lit: bounds, full: false };
  }

  const edge = nearestSide(point, bounds, () => EDGE_REACH);

  return (edge && along(layout, edge, bounds)) ?? within(point, layout, bounds);
};
