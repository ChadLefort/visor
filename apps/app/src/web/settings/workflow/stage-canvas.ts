import { NODE_WIDTH } from '@visor/shared/workflow/stage-canvas-units';
import { stageLanes } from '@visor/shared/workflow/workflow-config';
import { getSmoothStepPath, Position } from '@xyflow/react';
import type { Connection, Edge, Node, NodeChange, XYPosition } from '@xyflow/react';

import { stageFork, stageSteps } from './stage-lanes';
import { ADD_NODE } from './stage-places';
import {
  canPlaceAfter,
  placeAfter,
  returnChoices,
  setReturn,
  stageLabel,
  stageTags,
} from './workflow-draft';
import type { StageDraft, StageTag } from './workflow-draft';

export const HANDLE = {
  next: 'next',
  back: 'back',
  drop: 'drop',
  in: 'in',
  top: 'top',
  topIn: 'top-in',
} as const;

export type StageNodeData = {
  label: string;
  number: number;
  tags: StageTag[];
  off: boolean;
  canGoBack: boolean;
  lane?: string;
};

export type StageNodeType = Node<StageNodeData, 'stage'>;

export type AddNodeType = Node<{ onAdd: () => void; disabled: boolean }, 'add'>;

export type CanvasNode = StageNodeType | AddNodeType;

// Lets the Vim pane engine step through the stages with j and k, as it does a list's rows.
const VIM_ROW: Record<string, string> = { 'data-vim-item': '' };

type NodeOptions = {
  places: ReadonlyMap<string, XYPosition>;
  editable: boolean;
  onAdd: () => void;
};

const LANE_NAMES = { here: 'Do it here', split: 'Split it' } as const;

const laneNames = (stages: readonly StageDraft[]) => {
  const lanes = stageLanes(stages);

  return lanes.map((lane, index) => ({
    name: lane && LANE_NAMES[lane],
    starts: lane !== undefined && lanes[index - 1] !== lane,
  }));
};

export const canvasNodes = (
  stages: readonly StageDraft[],
  picked: string | undefined,
  { places, editable, onAdd }: NodeOptions,
): CanvasNode[] => {
  const steps = stageSteps(stages);
  const lanes = laneNames(stages);

  return [
    ...stages.map((stage, index): StageNodeType => {
      const label = stageLabel(stage);
      const tags = stageTags(stages, index);
      const number = steps[index] ?? index + 1;
      const lane = lanes[index];

      return {
        id: stage.id,
        type: 'stage',
        position: places.get(stage.id) ?? { x: 0, y: 0 },
        selected: stage.id === picked,
        draggable: editable,
        connectable: editable,
        deletable: false,
        ariaRole: 'button',
        ariaLabel: [
          `${number}. ${label}`,
          ...(lane?.name ? [lane.name] : []),
          ...tags.map((tag) => tag.label),
        ].join(', '),
        domAttributes: { ...VIM_ROW, 'aria-current': stage.id === picked ? 'true' : undefined },
        data: {
          label,
          number,
          tags,
          off: !stage.enabled,
          canGoBack: returnChoices(stages, index).length > 0,
          ...(lane?.starts && lane.name ? { lane: lane.name } : {}),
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
};

export type LineKind = 'next' | 'skip' | 'back';

export type LineData = {
  kind: LineKind;
  lift: number;
  forked?: boolean;
  rise?: number;
};

export type LineWay = Pick<LineData, 'forked' | 'rise'>;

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

const pairs = (indexes: readonly (number | undefined)[]) =>
  indexes.flatMap((from, at) => {
    const to = indexes[at + 1];

    return from === undefined || to === undefined ? [] : [[from, to] as const];
  });

const stageLinks = (stages: readonly StageDraft[]) => {
  const fork = stageFork(stages);

  if (!fork) return pairs(stages.map((_, index) => index));

  const { first, here, split, rejoin } = fork;
  const end = (split.at(-1) ?? first) + 1;
  const after = stages.map((_, index) => index).slice(end);

  return [
    ...pairs(stages.slice(0, first + 1).map((_, index) => index)),
    ...pairs([first, ...here, rejoin]),
    ...pairs([first, ...split, rejoin]),
    ...pairs(after),
  ];
};

type Places = ReadonlyMap<string, XYPosition>;

const between = (
  places: Places,
  before: readonly (StageDraft | undefined)[],
  after?: StageDraft,
) => {
  const rights = before.flatMap((stage) => {
    const place = stage && places.get(stage.id);

    return place ? [place.x + NODE_WIDTH] : [];
  });

  const left = after && places.get(after.id)?.x;

  return rights.length && left !== undefined ? (Math.max(...rights) + left) / 2 : undefined;
};

const rises = (stages: readonly StageDraft[], places: Places) => {
  const fork = stageFork(stages);

  if (!fork) return [];

  const { first, here, split, rejoin } = fork;
  const at = (index: number | undefined) => (index === undefined ? undefined : stages[index]);

  return [
    { from: first, to: split[0], rise: between(places, [at(first)], at(split[0])) },
    {
      from: split.at(-1),
      to: rejoin,
      rise: between(places, [at(here.at(-1)), at(split.at(-1))], at(rejoin)),
    },
  ];
};

const nextLines = (stages: readonly StageDraft[], places: Places) => {
  const forked = Boolean(stageFork(stages));
  const lane = rises(stages, places);

  return stageLinks(stages).flatMap(([from, to]) => {
    const stage = stages[from];
    const next = stages[to];

    if (!stage || !next) return [];

    const drawn = line('next', stage, next, 0);
    const rise = lane.find((each) => each.from === from && each.to === to)?.rise;

    return [
      {
        ...drawn,
        ...(forked && drawn.data
          ? { data: { ...drawn.data, forked, ...(rise === undefined ? {} : { rise }) } }
          : {}),
        ariaLabel: `${stageLabel(stage)}, then ${stageLabel(next)}`,
      },
    ];
  });
};

const skipLines = (stages: readonly StageDraft[]) => {
  const links = stageLinks(stages);

  return stages.flatMap((stage, index) => {
    const before = stages[links.find(([, to]) => to === index)?.[0] ?? -1];
    const after = stages[links.find(([from]) => from === index)?.[1] ?? -1];

    if (!stage.skippable || !stage.enabled || !before || !after) return [];

    return [
      {
        ...line('skip', before, after, 44),
        id: `skip:${stage.id}`,
        ariaLabel: `${stageLabel(before)} can go straight to ${stageLabel(after)}, leaving out ${stageLabel(stage)}`,
      },
    ];
  });
};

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

export const canvasEdges = (
  stages: readonly StageDraft[],
  picked: string | undefined,
  editable: boolean,
  places: Places = new Map(),
): CanvasEdge[] => [
  ...nextLines(stages, places),
  ...skipLines(stages),
  ...backLines(stages, picked, editable),
];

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

export const readNodeChanges = (changes: Iterable<NodeChange<CanvasNode>>) => {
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

// From the next handle, the stage it lands on moves to straight after, unless it's there already
// or that would take it into or out of the split lane.
const placedNext = (stages: readonly StageDraft[], from: number, target: string) => {
  const source = stages[from]?.id;

  return !source || stages[from + 1]?.id === target || !canPlaceAfter(stages, target, source)
    ? undefined
    : placeAfter(stages, target, source);
};

const wentBack = (stages: readonly StageDraft[], from: number, target: string) => {
  const stage = stages[from];

  if (!stage || stage.returnsTo.includes(target)) return undefined;

  return returnChoices(stages, from).some((choice) => choice.id === target)
    ? setReturn(stages, stage.id, target, true)
    : undefined;
};

export const connectedStages = (
  stages: readonly StageDraft[],
  { source, sourceHandle, target }: Drawn,
): StageDraft[] | undefined => {
  const from = stages.findIndex((stage) => stage.id === source);

  if (from === -1 || source === target || !stages.some((each) => each.id === target)) {
    return undefined;
  }

  if (sourceHandle === HANDLE.next) return placedNext(stages, from, target);

  return sourceHandle === HANDLE.back ? wentBack(stages, from, target) : undefined;
};

export const withoutLine = (stages: readonly StageDraft[], edge: CanvasEdge) =>
  edge.data?.kind === 'back' ? setReturn(stages, edge.source, edge.target, false) : undefined;

type Ends = { sourceX: number; sourceY: number; targetX: number; targetY: number };

const GAP = { start: 10, end: 7, head: 8 };

// How far above the row it goes on to a line crosses back over, on a forked rail: below the split
// lane's names and tags rather than through them.
const WRAP_ABOVE = 96;

const RUN = 16;

const turns = ({ sourceX, sourceY, targetX, targetY }: Ends, { forked, rise }: LineWay) => {
  const room =
    rise === undefined
      ? 0
      : Math.min(rise - sourceX - GAP.start, targetX - GAP.end - GAP.head - rise);

  if (rise !== undefined && room > 0) return { centerX: rise, offset: Math.min(RUN, room) };

  return forked && targetY > sourceY && targetX < sourceX ? { centerY: targetY - WRAP_ABOVE } : {};
};

export const linePath = (kind: LineKind, ends: Ends, lift: number, lane: LineWay = {}) => {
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
      offset: RUN,
      ...turns(ends, lane),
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
