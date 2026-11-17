import type { XYPosition } from '@xyflow/react';

import { stageFork, stageSteps } from './stage-lanes';
import type { StageDraft } from './workflow-draft';

// Where the canvas puts its stages and how tall it is, apart from React Flow's code, so the
// stages' page can keep the canvas's place while that code loads.

/** How wide a stage sits on the canvas: its circle, with its name and tags beneath. */
const NODE_WIDTH = 96;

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

// Where each row starts: a row with a split lane stage in it is taller by the lane's drop.
const rowTops = (slots: readonly Slot[], columns: number) => {
  const rows = Math.floor(Math.max(...slots.map((slot) => slot.column)) / columns) + 1;

  const dropped = (row: number) =>
    slots.some((slot) => slot.low && Math.floor(slot.column / columns) === row);

  return Array.from({ length: rows }, (_, row) =>
    Array.from({ length: row }, (_, above) => ROW + (dropped(above) ? LANE_DROP : 0)).reduce(
      (sum, height) => sum + height,
      0,
    ),
  );
};

// Each stage's place on a forked rail, wrapping by columns.
const forkPlaces = (stages: readonly StageDraft[], columns: number) => {
  const slots = forkSlots(stages);
  const tops = rowTops(slots, columns);

  return new Map(
    slots.map(({ id, column, low }) => [
      id,
      {
        x: (column % columns) * SLOT,
        y: (tops[Math.floor(column / columns)] ?? 0) + (low ? LANE_DROP : 0),
      },
    ]),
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

// A workflow with a split lane: the fork's own places, and a stage the owner placed keeps its
// place, the rest stepping down a row rather than land on it.
const placesWithFork = (stages: readonly StageDraft[], columns: number) => {
  const places = placed(stages);

  for (const [id, slot] of forkPlaces(stages, columns)) {
    if (places.has(id)) continue;

    places.set(id, clear(slot, places, stages.length));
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

  // With a split lane, the rail forks after the first stage; see `forkPlaces`.
  if (stageFork(stages)) return placesWithFork(stages, columns);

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
