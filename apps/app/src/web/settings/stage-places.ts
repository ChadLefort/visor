import type { XYPosition } from '@xyflow/react';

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
