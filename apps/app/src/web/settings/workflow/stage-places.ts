import {
  LANE_DROP,
  LANE_GUTTER,
  NODE_WIDTH,
  SLOT,
} from '@visor/shared/workflow/stage-canvas-units';
import type { XYPosition } from '@xyflow/react';

import { stageFork, stageSteps } from './stage-lanes';
import type { StageDraft } from './workflow-draft';

const ROW = 320;

const MARGIN = 24;

const ROW_HEIGHT = 310;

export const CANVAS_MIN_WIDTH = 6 * SLOT + 2 * MARGIN;

export const ADD_NODE = ':add';

const overlaps = (a: XYPosition, b: XYPosition) =>
  Math.abs(a.x - b.x) < NODE_WIDTH && Math.abs(a.y - b.y) < ROW / 2;

const nextSlot = (previous: XYPosition | undefined, last: number): XYPosition => {
  if (!previous) return { x: 0, y: 0 };

  return previous.x + SLOT > last
    ? { x: 0, y: previous.y + ROW }
    : { x: previous.x + SLOT, y: previous.y };
};

type Slot = { id: string; column: number; low: boolean };

const forkSlots = (stages: readonly StageDraft[]): Slot[] => {
  const steps = stageSteps(stages);

  const slots = stages.map((stage, index) => ({
    id: stage.id,
    column: (steps[index] ?? 1) - 1,
    low: Boolean(stage.lane),
  }));

  return [
    ...slots,
    { id: ADD_NODE, column: Math.max(...slots.map((slot) => slot.column)) + 1, low: false },
  ];
};

/**
 * The least a gutter shrinks to so the rail stays on one row: the widest tags' reach on both sides
 * of it, with a pixel either side of the line.
 */
const LANE_GUTTER_MIN = 28;

const gutters = (stages: readonly StageDraft[]) => {
  const fork = stageFork(stages);

  if (!fork) return new Set<number>();

  const { first, here, split, rejoin } = fork;

  return new Set([
    first + 1,
    ...(rejoin === undefined ? [] : [first + 1 + Math.max(here.length, split.length)]),
  ]);
};

const gutterFor = (count: number, before: ReadonlySet<number>, limit: number) => {
  const shared = [...before].filter((column) => column < count).length;
  const room = shared && Math.floor((limit - (count - 1) * SLOT) / shared);

  return room >= LANE_GUTTER_MIN && room < LANE_GUTTER ? room : LANE_GUTTER;
};

type ColumnPlace = { row: number; x: number };

const columnRun = (
  count: number,
  before: ReadonlySet<number>,
  { limit, gutter, breakAt }: { limit: number; gutter: number; breakAt?: number },
) => {
  const places: ColumnPlace[] = [];

  for (let column = 0; column < count; column++) {
    const previous = places[column - 1];
    const x = previous ? previous.x + SLOT + (before.has(column) ? gutter : 0) : 0;

    places.push(
      previous && (x > limit || column === breakAt)
        ? { row: previous.row + 1, x: 0 }
        : { row: previous?.row ?? 0, x },
    );
  }

  return places;
};

const columnPlaces = (count: number, before: ReadonlySet<number>, limit: number) => {
  const run = { limit, gutter: gutterFor(count, before, limit) };
  const places = columnRun(count, before, run);
  const [last, previous] = [places[count - 1], places[count - 2]];

  const alone =
    last && previous && last.row > previous.row && places[count - 3]?.row === previous.row;

  return alone ? columnRun(count, before, { ...run, breakAt: count - 2 }) : places;
};

const forkPlaces = (stages: readonly StageDraft[], limit: number) => {
  const slots = forkSlots(stages);

  const columns = columnPlaces(
    Math.max(...slots.map((slot) => slot.column)) + 1,
    gutters(stages),
    limit,
  );

  const rows = Math.max(...columns.map((column) => column.row)) + 1;

  const dropped = (row: number) =>
    slots.some((slot) => slot.low && columns[slot.column]?.row === row);

  const tops = Array.from({ length: rows }, (_, row) =>
    Array.from({ length: row }, (_, above) => ROW + (dropped(above) ? LANE_DROP : 0)).reduce(
      (sum, height) => sum + height,
      0,
    ),
  );

  return new Map(
    slots.map(({ id, column, low }) => {
      const { row = 0, x = 0 } = columns[column] ?? {};

      return [id, { x, y: (tops[row] ?? 0) + (low ? LANE_DROP : 0) }];
    }),
  );
};

const clear = (place: XYPosition, taken: ReadonlyMap<string, XYPosition>, tries: number) => {
  let free = place;

  const crowded = (at: XYPosition) => [...taken.values()].some((each) => overlaps(each, at));

  for (let tried = 0; tried <= tries && crowded(free); tried++) {
    free = { x: free.x, y: free.y + ROW };
  }

  return free;
};

const placed = (stages: readonly StageDraft[]) =>
  new Map(
    stages.flatMap((stage): [string, XYPosition][] =>
      stage.position ? [[stage.id, { ...stage.position }]] : [],
    ),
  );

const underPlaced = (
  stages: readonly StageDraft[],
  places: ReadonlyMap<string, XYPosition>,
  index: number,
  lined: ReadonlySet<string>,
): XYPosition | undefined => {
  const { here = [], split = [] } = stageFork(stages) ?? {};
  const at = split.indexOf(index);
  const standsFor = stages[here[at] ?? -1];
  const before = stages[split[at - 1] ?? -1];

  if (standsFor?.position) return { x: standsFor.position.x, y: standsFor.position.y + LANE_DROP };

  const previous = before && lined.has(before.id) ? places.get(before.id) : undefined;

  return previous && { x: previous.x + SLOT, y: previous.y };
};

const placesWithFork = (stages: readonly StageDraft[], limit: number) => {
  const places = placed(stages);
  const lined = new Set<string>();
  const indexes = new Map(stages.map((stage, index) => [stage.id, index]));

  for (const [id, slot] of forkPlaces(stages, limit)) {
    if (places.has(id)) continue;

    const under = underPlaced(stages, places, indexes.get(id) ?? -1, lined);

    if (under) lined.add(id);

    places.set(id, clear(under ?? slot, places, stages.length));
  }

  return places;
};

export const stagePlaces = (stages: readonly StageDraft[], width: number) => {
  const columns = Math.max(1, Math.floor((width - 2 * MARGIN) / SLOT));
  const last = (columns - 1) * SLOT;

  if (stageFork(stages)) return placesWithFork(stages, width - 2 * MARGIN - NODE_WIDTH);

  const places = placed(stages);

  let previous: XYPosition | undefined;

  for (const id of [...stages.map((stage) => stage.id), ADD_NODE]) {
    const placed = places.get(id);

    if (placed) {
      previous = placed;
      continue;
    }

    const place = clear(nextSlot(previous, last), places, stages.length);

    places.set(id, place);
    previous = place;
  }

  return places;
};

export const canvasHeight = (places: ReadonlyMap<string, XYPosition>) => {
  const rows = [...places.values()].map((place) => place.y);
  const span = rows.length ? Math.max(...rows) - Math.min(...rows) : 0;

  return span + ROW_HEIGHT;
};
