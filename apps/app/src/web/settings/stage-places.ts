import type { XYPosition } from '@xyflow/react';

import { stageFork, stageSteps } from './stage-lanes';
import type { StageDraft } from './workflow-draft';

// Where the canvas puts its stages and how tall it is, apart from React Flow's code, so the
// stages' page can keep the canvas's place while that code loads.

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

const overlaps = (a: XYPosition, b: XYPosition) =>
  Math.abs(a.x - b.x) < NODE_WIDTH && Math.abs(a.y - b.y) < ROW / 2;

// Right of the stage before it on the rail, or the start of the next row once it's past the width.
const nextSlot = (previous: XYPosition | undefined, last: number): XYPosition => {
  if (!previous) return { x: 0, y: 0 };

  return previous.x + SLOT > last
    ? { x: 0, y: previous.y + ROW }
    : { x: previous.x + SLOT, y: previous.y };
};

/** How far below its own the split lane's row sits, clear of the stages' names and tags above. */
export const LANE_DROP = 168;

type Slot = { id: string; column: number; low: boolean };

// Each stage's column on a forked rail, its step less one, and whether it's in the split lane,
// which runs a little below the rest. The stages done in the conversation itself keep one even step
// from the first to the last, then Add stage, and the lane runs under the stages it stands in for.
// A lane longer than them would run past the stage they rejoin at, so that stage, and the ones
// after it, wait until the lane ends, as their steps do.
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
 * The room a forked rail adds before the lanes start and again before the stage they rejoin at, so
 * the line down into the split lane and the one back up run straight through clear space. A tag
 * reads as one even where it's wider than its stage: the widest, Waits for Start, reaches about
 * 13px past a stage's box on either side, and this leaves twice that clear between two of them.
 */
export const LANE_GUTTER = 48;

/**
 * The least a gutter shrinks to so the rail stays on one row: the widest tags' reach on both sides
 * of it, with a pixel either side of the line.
 */
export const LANE_GUTTER_MIN = 28;

// The columns a gutter comes before: the lanes' first, and the stage they rejoin at, if any.
const gutters = (stages: readonly StageDraft[]) => {
  const fork = stageFork(stages);

  if (!fork) return new Set<number>();

  const { first, here, split, rejoin } = fork;

  return new Set([
    first + 1,
    ...(rejoin === undefined ? [] : [first + 1 + Math.max(here.length, split.length)]),
  ]);
};

// The gutters' width: the whole of it when the rail fits on a row with it, less down to the least
// when that keeps it on one row, and the whole of it again on a rail that wraps anyway.
const gutterFor = (count: number, before: ReadonlySet<number>, limit: number) => {
  const shared = [...before].filter((column) => column < count).length;
  const room = shared && Math.floor((limit - (count - 1) * SLOT) / shared);

  return room >= LANE_GUTTER_MIN && room < LANE_GUTTER ? room : LANE_GUTTER;
};

type ColumnPlace = { row: number; x: number };

// Where each column sits, left to right with a gutter before the lanes and after them, starting a
// row whenever the next would pass `limit`, or at `breakAt`; a row's start needs no gutter.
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

// The columns' places; when the last, Add stage, would have a row to itself, the stage before it
// starts that row too.
const columnPlaces = (count: number, before: ReadonlySet<number>, limit: number) => {
  const run = { limit, gutter: gutterFor(count, before, limit) };
  const places = columnRun(count, before, run);
  const [last, previous] = [places[count - 1], places[count - 2]];

  const alone =
    last && previous && last.row > previous.row && places[count - 3]?.row === previous.row;

  return alone ? columnRun(count, before, { ...run, breakAt: count - 2 }) : places;
};

// Each stage's place on a forked rail: its column's, a row with a split lane stage in it taller
// by the lane's drop.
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

// The place, or rows further down until it's clear of the places taken, within as many tries as
// there are stages.
const clear = (place: XYPosition, taken: ReadonlyMap<string, XYPosition>, tries: number) => {
  let free = place;

  const crowded = (at: XYPosition) => [...taken.values()].some((each) => overlaps(each, at));

  for (let tried = 0; tried <= tries && crowded(free); tried++)
    free = { x: free.x, y: free.y + ROW };

  return free;
};

// The places the owner gave stages, which they keep.
const placed = (stages: readonly StageDraft[]) =>
  new Map(
    stages.flatMap((stage): [string, XYPosition][] =>
      stage.position ? [[stage.id, { ...stage.position }]] : [],
    ),
  );

// Where a split lane stage the owner hasn't placed goes when the stages it stands in for were: under
// the one it stands in for, or a step on from the lane stage before it once that was lined up so.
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

// A workflow with a split lane: the fork's own places, and a stage the owner placed keeps its
// place, the rest stepping down a row rather than land on it. A lane the owner left where Visor puts
// it hangs under the stages it stands in for wherever he put those.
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

/**
 * Where each stage and the Add stage circle sit, by id. A stage the owner placed keeps its place.
 * The rest follow the stage before them in order, left to right on one rail that wraps to further
 * rows when it's wider than `width`, and step down a row rather than land on a placed stage. With
 * nothing placed, that's the plain rail. A workflow with a split lane forks after its first stage:
 * the lane runs below the stages it stands in for, and both rejoin at the stage after them.
 */
export const stagePlaces = (stages: readonly StageDraft[], width: number) => {
  const columns = Math.max(1, Math.floor((width - 2 * MARGIN) / SLOT));
  const last = (columns - 1) * SLOT;

  // With a split lane, the rail forks after the first stage, as far right as a stage fits; see
  // `forkPlaces`.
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

/**
 * How tall the canvas is for the stages' places: the mockup's one row, growing with every row
 * more, so stages laid out on their own always show at full size.
 */
export const canvasHeight = (places: ReadonlyMap<string, XYPosition>) => {
  const rows = [...places.values()].map((place) => place.y);
  const span = rows.length ? Math.max(...rows) - Math.min(...rows) : 0;

  return span + ROW_HEIGHT;
};
