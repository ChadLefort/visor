import { paneFrames } from './pane-frames';
import type { PaneDivider, PaneFrame } from './pane-frames';
import {
  evened,
  insertAlong,
  insertBeside,
  leaves,
  normalized,
  removed,
  renamed,
  sharesAt,
  tidy,
} from './pane-tree';
import type { PaneNode, PaneSide } from './pane-tree';
import { PANE_LIMITS } from './window-panes';

export type PaneLayout = {
  root: PaneNode;
  focused: string;
  maximized?: string;
  focusOrder: readonly string[];
};

export const paneLayout = (pane: string): PaneLayout => ({
  root: pane,
  focused: pane,
  focusOrder: [pane],
});

export const focusPane = (layout: PaneLayout, pane: string): PaneLayout => {
  if (!leaves(layout.root).includes(pane)) return layout;

  return {
    ...layout,
    focused: pane,
    focusOrder: [pane, ...layout.focusOrder.filter((other) => other !== pane)],
    maximized: layout.maximized && pane,
  };
};

const fits = (frame: PaneFrame | undefined) =>
  Boolean(frame && frame.width >= PANE_LIMITS.minWidth && frame.height >= PANE_LIMITS.minHeight);

const roomForMore = (layout: PaneLayout, added: string) => {
  const panes = leaves(layout.root);

  return !panes.includes(added) && panes.length < PANE_LIMITS.panes;
};

const grown = (layout: PaneLayout, root: PaneNode, added: string): PaneLayout =>
  focusPane({ ...layout, root: normalized(root), maximized: undefined }, added);

export const splitPane = (
  layout: PaneLayout,
  target: string,
  side: PaneSide,
  added: string,
  bounds: PaneFrame,
) => {
  if (!leaves(layout.root).includes(target) || !roomForMore(layout, added)) return undefined;

  const next = grown(layout, insertBeside(layout.root, added, target, side), added);
  const { panes } = paneFrames(next.root, bounds);

  return fits(panes[target]) && fits(panes[added]) ? next : undefined;
};

export const splitEdge = (layout: PaneLayout, side: PaneSide, added: string, bounds: PaneFrame) => {
  if (!roomForMore(layout, added)) return undefined;

  const next = grown(layout, insertAlong(layout.root, added, side), added);

  return Object.values(paneFrames(next.root, bounds).panes).every(fits) ? next : undefined;
};

export const closePane = (layout: PaneLayout, pane: string): PaneLayout | undefined => {
  const rest = leaves(layout.root).includes(pane) ? removed(layout.root, pane) : undefined;

  if (rest === undefined) return undefined;

  const root = normalized(rest);

  const next = {
    ...layout,
    root,
    focusOrder: layout.focusOrder.filter((other) => other !== pane),
    maximized: layout.maximized === pane ? undefined : layout.maximized,
  };

  if (layout.focused !== pane) return next;

  const last = next.focusOrder[0] ?? leaves(root)[0];

  return last === undefined ? next : focusPane(next, last);
};

const placed = (layout: PaneLayout, pane: string, moved: PaneNode, bounds: PaneFrame) => {
  const next = grown(layout, moved, pane);
  const frames = paneFrames(next.root, bounds).panes;
  const before = paneFrames(layout.root, bounds).panes;

  const changed = Object.entries(frames).some(
    ([id, frame]) => JSON.stringify(frame) !== JSON.stringify(before[id]),
  );

  return changed && Object.values(frames).every(fits) ? next : undefined;
};

export const movePane = (
  layout: PaneLayout,
  pane: string,
  target: string,
  side: PaneSide,
  bounds: PaneFrame,
) => {
  const panes = leaves(layout.root);

  if (pane === target || !panes.includes(pane) || !panes.includes(target)) return undefined;

  const rest = removed(layout.root, pane);

  return rest === undefined
    ? undefined
    : placed(layout, pane, insertBeside(normalized(rest), pane, target, side), bounds);
};

export const moveToEdge = (layout: PaneLayout, pane: string, side: PaneSide, bounds: PaneFrame) => {
  const rest = leaves(layout.root).includes(pane) ? removed(layout.root, pane) : undefined;

  return rest === undefined
    ? undefined
    : placed(layout, pane, insertAlong(normalized(rest), pane, side), bounds);
};

export const swapPanes = (layout: PaneLayout, pane: string, other: string) => {
  const panes = leaves(layout.root);

  if (pane === other || !panes.includes(pane) || !panes.includes(other)) return undefined;

  return grown(layout, renamed(layout.root, { [pane]: other, [other]: pane }), pane);
};

export const resizePanes = (
  layout: PaneLayout,
  { path, index }: PaneDivider,
  share: number,
): PaneLayout => {
  const root = sharesAt(layout.root, path, (shares) => {
    const leading = shares[index];
    const trailing = shares[index + 1];

    if (leading === undefined || trailing === undefined) return shares;

    const both = leading + trailing;

    return shares.with(index, both * share).with(index + 1, both * (1 - share));
  });

  return { ...layout, root: normalized(root) };
};

export const evenPanes = (layout: PaneLayout): PaneLayout => ({
  ...layout,
  root: normalized(evened(layout.root)),
});

export const toggleMaximized = (layout: PaneLayout, pane: string): PaneLayout => {
  const panes = leaves(layout.root);

  if (!panes.includes(pane) || panes.length < 2) return layout;

  return layout.maximized === pane
    ? { ...layout, maximized: undefined }
    : { ...focusPane(layout, pane), maximized: pane };
};

export const fitPane = (
  layout: PaneLayout,
  added: string,
  places: readonly { pane: string; side: PaneSide }[],
  bounds: PaneFrame,
) => {
  const frames = paneFrames(layout.root, bounds).panes;
  const area = (pane: string) => (frames[pane]?.width ?? 0) * (frames[pane]?.height ?? 0);

  const largest = leaves(layout.root)
    .toSorted((a, b) => area(b) - area(a))
    .flatMap((pane) => [
      { pane, side: 'right' as const },
      { pane, side: 'down' as const },
    ]);

  for (const { pane, side } of [...places, ...largest]) {
    const next = splitPane(layout, pane, side, added, bounds);

    if (next) return next;
  }

  return undefined;
};

export const soundLayout = (layout: PaneLayout) => {
  const panes = leaves(layout.root);

  return (
    tidy(layout.root) &&
    new Set(panes).size === panes.length &&
    panes.length <= PANE_LIMITS.panes &&
    panes.includes(layout.focused) &&
    (layout.maximized === undefined || panes.includes(layout.maximized))
  );
};
