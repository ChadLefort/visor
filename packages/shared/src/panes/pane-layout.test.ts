import { expect, test } from 'bun:test';

import { findDrop } from './pane-drop';
import { dividerShare, neighbor, paneFrames } from './pane-frames';
import type { PaneFrame } from './pane-frames';
import {
  closePane,
  evenPanes,
  fitPane,
  focusPane,
  movePane,
  moveToEdge,
  resizePanes,
  soundLayout,
  splitEdge,
  splitPane,
  swapPanes,
  toggleMaximized,
} from './pane-layout';
import type { PaneLayout } from './pane-layout';
import cases from './pane-layout.fixtures.json';
import { settle } from './pane-snap';
import { normalized } from './pane-tree';
import type { PaneNode, PaneSide } from './pane-tree';

// oxlint-disable-next-line visor/comments -- TypeScript widens a JSON import's literals to string
type Change =
  | { kind: 'split'; pane: string; side: PaneSide; added: string }
  | { kind: 'edge'; side: PaneSide; added: string }
  | { kind: 'close' | 'focus' | 'maximize'; pane: string }
  | { kind: 'move'; pane: string; target: string; side: PaneSide }
  | { kind: 'moveToEdge'; pane: string; side: PaneSide }
  | { kind: 'swap'; pane: string; other: string }
  | { kind: 'fit'; added: string; places: { pane: string; side: PaneSide }[] }
  | { kind: 'even' }
  | { kind: 'resize'; divider: number; share: number };

const layouts = cases.layouts as unknown as Record<string, PaneLayout>;

const layoutOf = (name: string) => {
  const layout = layouts[name];

  if (!layout) throw new Error(`No layout ${name}`);

  return layout;
};

const dividerOf = (layout: PaneLayout, bounds: PaneFrame, index: number) => {
  const divider = paneFrames(layout.root, bounds).dividers[index];

  if (!divider) throw new Error(`No divider ${index}`);

  return divider;
};

const rounded = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value), (_, each: unknown) =>
    typeof each === 'number' ? Number(each.toFixed(5)) : each,
  );

const apply = (layout: PaneLayout, change: Change, bounds: PaneFrame) => {
  switch (change.kind) {
    case 'split':
      return splitPane(layout, change.pane, change.side, change.added, bounds);
    case 'edge':
      return splitEdge(layout, change.side, change.added, bounds);
    case 'close':
      return closePane(layout, change.pane);
    case 'focus':
      return focusPane(layout, change.pane);
    case 'maximize':
      return toggleMaximized(layout, change.pane);
    case 'move':
      return movePane(layout, change.pane, change.target, change.side, bounds);
    case 'moveToEdge':
      return moveToEdge(layout, change.pane, change.side, bounds);
    case 'swap':
      return swapPanes(layout, change.pane, change.other);
    case 'fit':
      return fitPane(layout, change.added, change.places, bounds);
    case 'even':
      return evenPanes(layout);
    case 'resize':
      return resizePanes(layout, dividerOf(layout, bounds, change.divider), change.share);
  }
};

test.each(cases.normalized)('$name', ({ node, result }) => {
  expect(rounded(normalized(node as PaneNode))).toEqual(rounded(result));
});

test.each(cases.frames)('$name', ({ layout, bounds, panes, dividers }) => {
  const frames = paneFrames(layoutOf(layout).root, bounds);

  expect(frames.panes).toEqual(panes);
  expect(frames.dividers.map(({ frame }) => frame)).toEqual(dividers);
});

test.each(cases.changes)('$name', ({ layout, bounds, change, result }) => {
  const next = apply(layoutOf(layout), change as Change, bounds);

  expect(rounded(next ?? null)).toEqual(rounded(result));
});

test.each(cases.dividers)('$name', ({ layout, bounds, divider, position, share }) => {
  expect(dividerShare(dividerOf(layoutOf(layout), bounds, divider), position)).toBeCloseTo(
    share,
    5,
  );
});

test.each(cases.snaps)('$name', ({ layout, bounds, divider, position, settled, snapped }) => {
  const { dividers } = paneFrames(layoutOf(layout).root, bounds);
  const landed = settle(position, dividerOf(layoutOf(layout), bounds, divider), dividers);

  expect(landed).toEqual({ position: settled, snapped });
});

test.each(cases.neighbors)('$name', (each) => {
  const { panes } = paneFrames(layoutOf(each.layout).root, each.bounds);

  expect(neighbor(panes, each.pane, each.side as PaneSide, each.recent) ?? null).toBe(
    each.neighbor,
  );
});

test.each(cases.drops)('$name', ({ layout, bounds, point, drop }) => {
  expect(rounded(findDrop(point, layoutOf(layout), bounds) ?? null)).toEqual(rounded(drop));
});

test.each(cases.sound)('$name is sound: $sound', ({ layout, sound }) => {
  expect(soundLayout(layout as unknown as PaneLayout)).toBe(sound);
});
