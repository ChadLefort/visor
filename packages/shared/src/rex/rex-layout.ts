import type { PaneFrame } from '../panes/pane-frames';
import { neighbor } from '../panes/pane-frames';
import type { PaneSide } from '../panes/pane-tree';
import { REX_SHELL_PROGRAMS } from './rex';
import type { RexLayout, RexPane, RexSession, RexStatus, RexWindow } from './rex';

export type RexFrames = Readonly<Record<string, PaneFrame>>;

const pruned = (layout: RexLayout, kept: ReadonlySet<string>): RexLayout | undefined => {
  if ('pane' in layout) return kept.has(layout.pane) ? layout : undefined;

  const before = pruned(layout.split.before, kept);
  const after = pruned(layout.split.after, kept);

  return before && after ? { split: { ...layout.split, before, after } } : (before ?? after);
};

const place = (
  layout: RexLayout,
  room: PaneFrame,
  gap: number,
  into: Record<string, PaneFrame>,
) => {
  if ('pane' in layout) {
    into[layout.pane] = room;

    return;
  }

  const { direction, ratio, before, after } = layout.split;
  const across = direction === 'horizontal';
  const length = across ? room.width : room.height;
  const left = Math.max(0, length - gap);
  const leading = gap > 0 ? Math.round(left * ratio) : left * ratio;
  const trailing = left - leading;

  place(before, { ...room, [across ? 'width' : 'height']: leading }, gap, into);
  place(
    after,
    across
      ? { ...room, x: room.x + leading + gap, width: trailing }
      : { ...room, y: room.y + leading + gap, height: trailing },
    gap,
    into,
  );
};

const placed = ({ rect: [x, y, width, height] }: RexPane, room: PaneFrame, inset = 0) => ({
  x: room.x + x * room.width + inset,
  y: room.y + y * room.height + inset,
  width: width * room.width - 2 * inset,
  height: height * room.height - 2 * inset,
});

export const rexFrames = (window: RexWindow, room: PaneFrame, gap: number): RexFrames => {
  const { panes, zoomed, layout } = window;
  const [first] = panes;

  if (first && panes.length === 1) return { [first.id]: room };

  if (zoomed && panes.some(({ id }) => id === zoomed)) return { [zoomed]: room };

  const tiled = panes.filter(({ floating }) => !floating);
  const tree = layout && pruned(layout, new Set(tiled.map(({ id }) => id)));
  const frames: Record<string, PaneFrame> = {};

  if (tree) place(tree, room, gap, frames);

  for (const pane of panes) {
    if (pane.floating) frames[pane.id] = placed(pane, room);
    else frames[pane.id] ??= placed(pane, room, tiled.length > 1 ? gap / 2 : 0);
  }

  return frames;
};

export const rexStacked = ({ panes }: RexWindow) => [
  ...panes.filter(({ floating }) => !floating),
  ...panes.filter(({ floating }) => floating),
];

const shownPane = ({ focused, panes }: RexWindow) => focused ?? panes[0]?.id;

export const rexFocused = (window: RexWindow, recent: readonly string[]) =>
  recent.find((id) => window.panes.some((pane) => pane.id === id)) ?? shownPane(window);

const WHOLE = { x: 0, y: 0, width: 1000, height: 1000 };

export const rexNeighbor = (window: RexWindow, side: PaneSide, recent: readonly string[]) => {
  const from = rexFocused(window, recent);

  return from && neighbor(rexFrames(window, WHOLE, 0), from, side, recent);
};

const edgeGap = (frame: PaneFrame, edge: PaneSide) => {
  if (edge === 'left') return frame.x;

  if (edge === 'right') return WHOLE.width - frame.x - frame.width;

  return edge === 'up' ? frame.y : WHOLE.height - frame.y - frame.height;
};

export const rexEntry = (window: RexWindow, edge: PaneSide, recent: readonly string[]) => {
  const frames = rexFrames(window, WHOLE, 0);

  const gaps = window.panes.flatMap(({ id }) => {
    const frame = frames[id];

    return frame ? [{ id, gap: edgeGap(frame, edge) }] : [];
  });

  const nearest = Math.min(...gaps.map(({ gap }) => gap));

  const age = (id: string) => {
    const at = recent.indexOf(id);

    return at < 0 ? recent.length : at;
  };

  return gaps.filter(({ gap }) => gap - nearest < 1).toSorted((a, b) => age(a.id) - age(b.id))[0]
    ?.id;
};

export const rexSessionName = ({ label }: Pick<RexSession, 'label'>) => label || 'Session';

export const rexWindowName = (window: RexWindow, number: number) =>
  window.label || window.panes.find(({ id }) => id === shownPane(window))?.label || `Tab ${number}`;

export const rexPaneCount = ({ panes }: RexWindow) =>
  panes.length === 1 ? '1 pane' : `${panes.length} panes`;

const SHELLS: ReadonlySet<string> = new Set(REX_SHELL_PROGRAMS);

export const rexPrograms = ({ panes }: RexWindow) => [
  ...new Set(
    panes
      .map(({ program }) => program.trim())
      .filter((program) => program && !SHELLS.has(program.toLowerCase())),
  ),
];

const URGENCY = ['blocked', 'error', 'working', 'done', 'idle'] as const satisfies RexStatus[];

export const rexWindowStatus = ({ panes }: RexWindow): RexStatus =>
  URGENCY.find((status) => panes.some((pane) => pane.status === status)) ?? 'idle';

export const REX_STATUS_LABELS: Record<Exclude<RexStatus, 'idle'>, string> = {
  blocked: 'Needs you',
  working: 'Working',
  error: 'Failed',
  done: 'Done',
};
