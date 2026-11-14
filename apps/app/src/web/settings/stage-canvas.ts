import {
  type Connection,
  type Edge,
  getSmoothStepPath,
  type Node,
  type NodeChange,
  Position,
  type XYPosition,
} from '@xyflow/react';

import {
  placeAfter,
  returnChoices,
  setReturn,
  type StageDraft,
  stageLabel,
  type StageTag,
  stageTags,
} from './workflow-draft';

/** How wide a stage sits on the canvas: its circle, with its name and tags beneath. */
export const NODE_WIDTH = 96;

/** From one stage's left edge to the next one's on the rail. */
const SLOT = 104;

/** From one row of the rail to the next, with room above each for the arcs over it. */
const ROW = 320;

/** What the canvas keeps clear on either side of the rail. */
const MARGIN = 24;

/** The canvas's height for one row, as the mockup has it. */
const ROW_HEIGHT = 310;

/**
 * The narrowest the canvas is drawn at: six stages to a row at full size. Narrower, the rail wraps
 * into a tangle, so the stages show as a list instead.
 */
export const CANVAS_MIN_WIDTH = 6 * SLOT + 2 * MARGIN;

/** The Add stage circle, which sits after the last stage. It can't be a stage's id. */
export const ADD_NODE = ':add';

/**
 * The handles on a stage: `next` and `back` start the owner's connections, `drop` covers the stage
 * while one is drawn so it can land anywhere on it, and the rest only anchor the lines.
 */
export const HANDLE = {
  next: 'next',
  back: 'back',
  drop: 'drop',
  in: 'in',
  top: 'top',
  topIn: 'top-in',
} as const;

const overlaps = (a: XYPosition, b: XYPosition) =>
  Math.abs(a.x - b.x) < NODE_WIDTH && Math.abs(a.y - b.y) < ROW / 2;

// Right of the stage before it on the rail, or the start of the next row once it's past the width.
const nextSlot = (previous: XYPosition | undefined, last: number): XYPosition => {
  if (!previous) return { x: 0, y: 0 };

  return previous.x + SLOT > last
    ? { x: 0, y: previous.y + ROW }
    : { x: previous.x + SLOT, y: previous.y };
};

/**
 * Where each stage and the Add stage circle sit, by id. A stage the owner placed keeps its place.
 * The rest follow the stage before them in order, left to right on one rail that wraps to further
 * rows when it's wider than `width`, and step down a row rather than land on a placed stage. With
 * nothing placed, that's the plain rail.
 */
export const stagePlaces = (stages: readonly StageDraft[], width: number) => {
  const places = new Map<string, XYPosition>();
  const columns = Math.max(1, Math.floor((width - 2 * MARGIN) / SLOT));
  const last = (columns - 1) * SLOT;

  for (const stage of stages) if (stage.position) places.set(stage.id, { ...stage.position });

  let previous: XYPosition | undefined;

  for (const id of [...stages.map((stage) => stage.id), ADD_NODE]) {
    const placed = places.get(id);

    if (placed) {
      previous = placed;
      continue;
    }

    let place = nextSlot(previous, last);
    const taken = [...places.values()];

    for (
      let tries = 0;
      tries <= stages.length && taken.some((each) => overlaps(each, place));
      tries++
    )
      place = { x: place.x, y: place.y + ROW };

    places.set(id, place);
    previous = place;
  }

  return places;
};

/**
 * How tall the canvas is for the stages' places: the mockup's one row, growing with every row
 * more, so stages laid out on their own always show at full size.
 */
export const canvasHeight = (places: ReadonlyMap<string, XYPosition>) => {
  const rows = [...places.values()].map((place) => place.y);
  const span = rows.length ? Math.max(...rows) - Math.min(...rows) : 0;

  return span + ROW_HEIGHT;
};

export type StageNodeData = {
  label: string;
  number: number;
  tags: StageTag[];
  off: boolean;
  /** Whether any earlier stage can change files, so it has somewhere to go back to. */
  canGoBack: boolean;
};

export type StageNodeType = Node<StageNodeData, 'stage'>;

export type AddNodeType = Node<{ onAdd: () => void; disabled: boolean }, 'add'>;

export type CanvasNode = StageNodeType | AddNodeType;

// Lets the Vim pane engine step through the stages with j and k, as it does a list's rows.
const VIM_ROW: Record<string, string> = { 'data-vim-item': '' };

type NodeOptions = {
  places: ReadonlyMap<string, XYPosition>;
  /** Whether the owner can change the workflow, so stages move and connect. */
  editable: boolean;
  onAdd: () => void;
};

/** A node for each stage in order, with its number, name and tags, then the Add stage circle. */
export const canvasNodes = (
  stages: readonly StageDraft[],
  picked: string | undefined,
  { places, editable, onAdd }: NodeOptions,
): CanvasNode[] => [
  ...stages.map((stage, index): StageNodeType => {
    const label = stageLabel(stage);
    const tags = stageTags(stages, index);

    return {
      id: stage.id,
      type: 'stage',
      position: places.get(stage.id) ?? { x: 0, y: 0 },
      selected: stage.id === picked,
      draggable: editable,
      connectable: editable,
      deletable: false,
      ariaRole: 'button',
      ariaLabel: [`${index + 1}. ${label}`, ...tags.map((tag) => tag.label)].join(', '),
      domAttributes: { ...VIM_ROW, 'aria-current': stage.id === picked ? 'true' : undefined },
      data: {
        label,
        number: index + 1,
        tags,
        off: !stage.enabled,
        canGoBack: returnChoices(stages, index).length > 0,
      },
    };
  }),
  {
    id: ADD_NODE,
    type: 'add',
    position: places.get(ADD_NODE) ?? { x: 0, y: 0 },
    draggable: false,
    selectable: false,
    connectable: false,
    deletable: false,
    focusable: false,
    className: 'nodrag nopan',
    // React Flow lets presses through only to nodes it can pick or drag; this one's a button.
    style: { pointerEvents: 'all' },
    data: { onAdd, disabled: !editable },
  },
];

export type LineKind = 'next' | 'skip' | 'back';

export type LineData = { kind: LineKind; lift: number };

export type CanvasEdge = Edge<LineData, 'line'>;

const line = (kind: LineKind, from: StageDraft, to: StageDraft, lift: number): CanvasEdge => ({
  id: `${kind}:${from.id}:${to.id}`,
  type: 'line',
  source: from.id,
  target: to.id,
  sourceHandle: kind === 'next' ? HANDLE.next : HANDLE.top,
  targetHandle: kind === 'next' ? HANDLE.in : HANDLE.topIn,
  className: `stage-line stage-line-${kind}`,
  selectable: false,
  focusable: false,
  deletable: false,
  data: { kind, lift },
});

// The main line from each stage to the next one in order.
const nextLines = (stages: readonly StageDraft[]) =>
  stages.flatMap((stage, index) => {
    const next = stages[index + 1];

    return next
      ? [
          {
            ...line('next', stage, next, 0),
            ariaLabel: `${stageLabel(stage)}, then ${stageLabel(next)}`,
          },
        ]
      : [];
  });

// An arc over each stage the first stage can leave out, from the stage before it to the one after.
const skipLines = (stages: readonly StageDraft[]) =>
  stages.flatMap((stage, index) => {
    const before = stages[index - 1];
    const after = stages[index + 1];

    if (!stage.skippable || !stage.enabled || !before || !after) return [];

    return [
      {
        ...line('skip', before, after, 44),
        id: `skip:${stage.id}`,
        ariaLabel: `${stageLabel(before)} can go straight to ${stageLabel(after)}, leaving out ${stageLabel(stage)}`,
      },
    ];
  });

// Arcs from the picked stage back to each stage it can go back to, the further back the higher.
const backLines = (
  stages: readonly StageDraft[],
  picked: string | undefined,
  editable: boolean,
) => {
  const at = stages.findIndex((stage) => stage.id === picked);
  const stage = stages[at];

  if (!stage) return [];

  return stage.returnsTo.flatMap((id) => {
    const to = stages.findIndex((each) => each.id === id);
    const target = stages[to];

    if (!target) return [];

    return [
      {
        ...line('back', stage, target, Math.min(118, 40 + 20 * Math.abs(at - to))),
        selectable: editable,
        focusable: true,
        deletable: editable,
        // React Flow puts lines before stages in the page; Tab reaches these after the picked stage.
        domAttributes: { tabIndex: -1 },
        ariaLabel: `${stageLabel(stage)} can go back to ${stageLabel(target)}`,
      },
    ];
  });
};

/**
 * The lines between the stages: the main line through them in order, an arc over each stage that
 * can be left out, and the picked stage's arcs back to where it can go back to.
 */
export const canvasEdges = (
  stages: readonly StageDraft[],
  picked: string | undefined,
  editable: boolean,
): CanvasEdge[] => [
  ...nextLines(stages),
  ...skipLines(stages),
  ...backLines(stages, picked, editable),
];

/**
 * Where Tab goes next on the canvas when it moves onto or off a way back: the stages in order,
 * with the picked stage's ways back straight after it, then Add stage. Nothing when the browser's
 * own order already does it.
 */
export const tabStop = (
  stages: readonly StageDraft[],
  picked: string | undefined,
  lines: readonly string[],
  { from, back }: { from: string; back: boolean },
) => {
  const order = [
    ...stages.flatMap((stage) => (stage.id === picked ? [stage.id, ...lines] : [stage.id])),
    ADD_NODE,
  ];

  const at = order.indexOf(from);
  const to = at < 0 ? undefined : order[at + (back ? -1 : 1)];

  return to && (lines.includes(from) || lines.includes(to)) ? to : undefined;
};

type Dimensions = { width: number; height: number };

/**
 * What React Flow says happened to the nodes: the sizes it measured, the stage picked, where
 * stages are while dragged, and where a drag or an arrow key left them.
 */
export const readNodeChanges = (changes: readonly NodeChange<CanvasNode>[]) => {
  const sizes = new Map<string, Dimensions>();
  const moving = new Map<string, XYPosition>();
  const ended = new Map<string, XYPosition>();
  let picked: string | undefined;

  for (const change of changes) {
    if (change.type === 'dimensions' && change.dimensions) sizes.set(change.id, change.dimensions);

    if (change.type === 'select' && change.selected && change.id !== ADD_NODE) picked = change.id;

    if (change.type !== 'position' || !change.position) continue;

    (change.dragging ? moving : ended).set(change.id, change.position);
  }

  return { sizes, moving, ended, picked };
};

type Drawn = Pick<Connection, 'source' | 'target'> & { sourceHandle?: string | null };

/**
 * The stages once a connection the owner drew is made, or nothing when it isn't allowed. From the
 * next handle, the stage it lands on moves to straight after; there's one next stage, never a
 * branch. From the back handle, an earlier stage that can change files becomes one it can go back
 * to.
 */
export const connectedStages = (
  stages: readonly StageDraft[],
  { source, sourceHandle, target }: Drawn,
): StageDraft[] | undefined => {
  const from = stages.findIndex((stage) => stage.id === source);
  const stage = stages[from];

  if (!stage || source === target || !stages.some((each) => each.id === target)) return undefined;

  if (sourceHandle === HANDLE.next)
    return stages[from + 1]?.id === target ? undefined : placeAfter(stages, target, source);

  if (sourceHandle !== HANDLE.back || stage.returnsTo.includes(target)) return undefined;

  return returnChoices(stages, from).some((choice) => choice.id === target)
    ? setReturn(stages, source, target, true)
    : undefined;
};

/** The stages without a line the owner removed, which only a way back can be. */
export const withoutLine = (stages: readonly StageDraft[], edge: CanvasEdge) =>
  edge.data?.kind === 'back' ? setReturn(stages, edge.source, edge.target, false) : undefined;

type Ends = { sourceX: number; sourceY: number; targetX: number; targetY: number };

// The gap a line leaves before the circle it leaves and the one it points at.
const GAP = { start: 10, end: 7, head: 8 };

/**
 * A line's path and its arrowhead, in canvas units. The main line runs out of the right of one
 * circle into the left of the next, stepping round when the next is elsewhere; arcs rise from the
 * top of one circle and come down onto the top of another.
 */
export const linePath = (kind: LineKind, ends: Ends, lift: number) => {
  const { sourceX, sourceY, targetX, targetY } = ends;

  if (kind === 'next') {
    const tip = targetX - GAP.end;

    const [path] = getSmoothStepPath({
      sourceX: sourceX + GAP.start,
      sourceY,
      sourcePosition: Position.Right,
      targetX: tip - GAP.head,
      targetY,
      targetPosition: Position.Left,
      borderRadius: 12,
      offset: 16,
    });

    return {
      path,
      head: `M ${tip} ${targetY} L ${tip - GAP.head} ${targetY - 4.5} L ${tip - GAP.head} ${targetY + 4.5} Z`,
    };
  }

  const way = targetX >= sourceX ? 1 : -1;
  const from = sourceX + way * 12;
  const to = targetX - way * 12;
  const end = targetY - GAP.head - 1;

  return {
    path: `M ${from} ${sourceY - 3} C ${from} ${sourceY - 3 - lift}, ${to} ${end - lift}, ${to} ${end}`,
    head: `M ${to} ${targetY} L ${to - 4.5} ${end} L ${to + 4.5} ${end} Z`,
  };
};
