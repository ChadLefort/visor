import { reachable } from '@visor/shared/workflow-config';

import type { StageDraft } from './workflow-draft';
import { freeName, newStageId } from './workflow-names';

const stageNames = (stages: readonly StageDraft[]) => stages.map((stage) => stage.name);

const blankStage = (id: string, name: string): StageDraft => ({
  id,
  name,
  instructions: '',
  commands: '',
  enabled: true,
  readOnly: false,
  skippable: false,
  requiresPullRequest: false,
  movesJira: false,
  returnsTo: [],
});

/** Adds a stage at the end, with a free name and an id made from it. */
export const addStage = (stages: readonly StageDraft[]) => {
  const name = freeName('New stage', stageNames(stages));

  const stage = blankStage(newStageId(stages.map((each) => each.id)), name);

  return { stages: [...stages, stage], id: stage.id };
};

/** Puts a copy of the stage after it, under a name and id of its own. */
export const duplicateStage = (stages: readonly StageDraft[], id: string) => {
  const at = stages.findIndex((stage) => stage.id === id);
  const original = stages[at];

  // The split lane has one of each of its stages, so they aren't copied.
  if (!original || original.lane) return { stages: [...stages], id };

  const name = freeName(`${original.name.trim()} copy`, stageNames(stages));
  // Without a place of its own, the canvas puts the copy beside the original, not on top of it.
  const { position: _position, ...rest } = original;

  const copy: StageDraft = {
    ...rest,
    id: newStageId(stages.map((stage) => stage.id)),
    name,
    returnsTo: [...original.returnsTo],
  };

  return { stages: stages.toSpliced(at + 1, 0, copy), id: copy.id };
};

// Every stage going back only to earlier ones that can change files, as the workflow allows.
const keepReturns = (stages: readonly StageDraft[]) =>
  stages.map((stage, index) => {
    const earlier = stages.slice(0, index).filter(reachable);
    const returnsTo = stage.returnsTo.filter((id) => earlier.some((other) => other.id === id));

    return returnsTo.length === stage.returnsTo.length ? stage : { ...stage, returnsTo };
  });

/**
 * Removes the stage, and from where other stages go back to and a run hands back after. The split
 * lane's stages stay: turning its Split stage off is how a workflow stops splitting.
 */
export const removeStage = (stages: readonly StageDraft[], id: string) => {
  if (stages.some((stage) => stage.id === id && stage.lane)) return [...stages];

  return stages
    .filter((stage) => stage.id !== id)
    .map(({ handsBackAfter, ...stage }) => ({
      ...stage,
      returnsTo: stage.returnsTo.filter((target) => target !== id),
      ...(handsBackAfter && handsBackAfter !== id ? { handsBackAfter } : {}),
    }));
};

/**
 * Whether moving the stage `by` places keeps it in its own lane: a split lane stage stops at the
 * lane's ends.
 */
export const canMove = (stages: readonly StageDraft[], id: string, by: -1 | 1) => {
  const from = stages.findIndex((stage) => stage.id === id);
  const next = stages[from + by];

  return Boolean(stages[from]?.lane ? next?.lane : next);
};

// Where a stage moving `by` places from `from` goes once taken out: the next place, or for one
// outside the split lane that would land in it, past the whole lane.
const moveTarget = (stages: readonly StageDraft[], from: number, by: -1 | 1) => {
  const into = from + by;

  if (stages[from]?.lane || !stages[into]?.lane) return into;

  const lane = stages.flatMap((stage, index) => (stage.lane && index !== from ? [index] : []));

  // Taken out from before the lane, every lane stage sits a place earlier.
  return by === 1 ? (lane.at(-1) ?? into) : (lane[0] ?? into);
};

/**
 * Moves the stage `by` places, dropping where stages went back to that's no longer earlier. A
 * split lane stage moves within the lane; another stage moves past the whole lane, never into it.
 */
export const moveStage = (stages: readonly StageDraft[], id: string, by: -1 | 1) => {
  const from = stages.findIndex((stage) => stage.id === id);
  const moving = stages[from];

  if (!moving || !canMove(stages, id, by)) return [...stages];

  const rest = stages.toSpliced(from, 1);

  return keepReturns(rest.toSpliced(moveTarget(stages, from, by), 0, moving));
};

/**
 * Whether the stage can go directly after `after`: a split lane stage only after another, and any
 * other stage not inside the lane.
 */
export const canPlaceAfter = (stages: readonly StageDraft[], id: string, after: string) => {
  const moving = stages.find((stage) => stage.id === id);
  const rest = stages.filter((stage) => stage.id !== id);
  const at = rest.findIndex((stage) => stage.id === after);

  if (!moving || at < 0) return false;

  return moving.lane ? Boolean(rest[at]?.lane) : !(rest[at]?.lane && rest[at + 1]?.lane);
};

/**
 * Puts the stage directly after `after`, as drawing the canvas's next line to it does, dropping
 * where stages went back to that's no longer earlier. Nothing moves into or out of the split lane.
 */
export const placeAfter = (stages: readonly StageDraft[], id: string, after: string) => {
  if (!canPlaceAfter(stages, id, after)) return [...stages];

  const moving = stages.find((stage) => stage.id === id);
  const rest = stages.filter((stage) => stage.id !== id);
  const at = rest.findIndex((stage) => stage.id === after);

  return moving ? keepReturns(rest.toSpliced(at + 1, 0, moving)) : [...stages];
};

/** What a split lane stage does; the work itself is none. Only one that starts runs hands back. */
export const setStageKind = (stages: readonly StageDraft[], id: string, kind: StageDraft['kind']) =>
  keepReturns(
    stages.map((stage) => {
      if (stage.id !== id) return stage;

      const { kind: _kind, handsBackAfter, ...rest } = stage;

      return {
        ...rest,
        ...(kind ? { kind } : {}),
        ...(kind === 'runs' && handsBackAfter ? { handsBackAfter } : {}),
      };
    }),
  );

/** The stage a run hands back after, or none for the last stage the split lane stands in for. */
export const setHandsBackAfter = (
  stages: readonly StageDraft[],
  id: string,
  after: string | undefined,
) =>
  stages.map((stage) => {
    if (stage.id !== id) return stage;

    const { handsBackAfter: _after, ...rest } = stage;

    return after ? { ...rest, handsBackAfter: after } : rest;
  });

/** The stage's rules: a read-only one stops being somewhere others can go back to. */
export const setStageRule = (
  stages: readonly StageDraft[],
  id: string,
  rule: 'enabled' | 'readOnly' | 'skippable' | 'requiresPullRequest' | 'movesJira',
  value: boolean,
) => keepReturns(stages.map((stage) => (stage.id === id ? { ...stage, [rule]: value } : stage)));

/** Earlier stages that can change files, which the stage at `index` may go back to. */
export const returnChoices = (stages: readonly StageDraft[], index: number) =>
  stages.slice(0, index).filter(reachable);

/**
 * Lets the stage go back to `target`, or stops it, in the order the stages run. Only an earlier
 * stage that can change files can be one.
 */
export const setReturn = (
  stages: readonly StageDraft[],
  id: string,
  target: string,
  on: boolean,
) => {
  const index = stages.findIndex((stage) => stage.id === id);
  const choices = returnChoices(stages, index).map((stage) => stage.id);

  return stages.map((stage) =>
    stage.id === id
      ? {
          ...stage,
          returnsTo: choices.filter((each) =>
            each === target ? on : stage.returnsTo.includes(each),
          ),
        }
      : stage,
  );
};

// The furthest a stage can sit from the canvas's middle, as the workflow allows.
const CANVAS_LIMIT = 100_000;

const canvasNumber = (value: number) =>
  Math.min(CANVAS_LIMIT, Math.max(-CANVAS_LIMIT, Math.round(value)));

/** Each stage at the place given for it on the canvas, in whole numbers, and the rest as they were. */
export const placeStages = (
  stages: readonly StageDraft[],
  places: ReadonlyMap<string, { x: number; y: number }>,
) =>
  stages.map((stage) => {
    const place = places.get(stage.id);

    return place
      ? { ...stage, position: { x: canvasNumber(place.x), y: canvasNumber(place.y) } }
      : stage;
  });

/** Every stage back in the canvas's own layout, as Tidy up does. */
export const tidyStages = (stages: readonly StageDraft[]) =>
  stages.map(({ position: _position, ...stage }) => stage);
