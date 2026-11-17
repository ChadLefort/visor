import { expect, it } from 'bun:test';

import { DEFAULT_WORKFLOW, withSplitLane } from '@visor/shared/workflow-config';

import {
  canvasEdges,
  canvasNodes,
  connectedStages,
  HANDLE,
  linePath,
  readNodeChanges,
  stageLinks,
  tabStop,
  withoutLine,
} from './stage-canvas';
import {
  ADD_NODE,
  canvasHeight,
  LANE_DROP,
  LANE_GUTTER,
  LANE_GUTTER_MIN,
  stagePlaces,
} from './stage-places';
import { addStage, placeStages, type StageDraft, stagesDraft, tidyStages } from './workflow-draft';

const stages = () => stagesDraft(DEFAULT_WORKFLOW.stages);
const ids = (list: readonly StageDraft[] | undefined) => list?.map((stage) => stage.id);

const back = (list: readonly StageDraft[] | undefined, id: string) =>
  list?.find((stage) => stage.id === id)?.returnsTo;

// Wide enough for the eight default stages and Add stage on one row.
const WIDE = 1100;

it('lays the stages out on one rail in order, then Add stage, when none has a place', () => {
  const places = stagePlaces(stages(), WIDE);
  const xs = [...stages().map((stage) => stage.id), ADD_NODE].map((id) => places.get(id)?.x);

  expect(xs).toEqual([0, 104, 208, 312, 416, 520, 624, 728, 832]);
  expect(new Set([...places.values()].map((place) => place.y))).toEqual(new Set([0]));
  expect(canvasHeight(places)).toBe(310);
});

it('wraps the rail to further rows when the canvas is narrower, and grows to fit', () => {
  const places = stagePlaces(stages(), 480);

  // (480 - 48) / 104 gives four to a row.
  expect(places.get('implement')).toEqual({ x: 312, y: 0 });
  expect(places.get('validate')).toEqual({ x: 0, y: 320 });
  expect(places.get(ADD_NODE)).toEqual({ x: 0, y: 640 });
  // The canvas grows a row's height for every row, with no limit that would shrink the text.
  expect(canvasHeight(places)).toBe(950);

  // A canvas too narrow for even one slot still lays out a column.
  expect(stagePlaces(stages(), 40).get('branch')).toEqual({ x: 0, y: 320 });
});

it('keeps placed stages where they are, and puts the rest after the stage before them', () => {
  const placed = placeStages(
    stages(),
    new Map([
      ['implement', { x: 600, y: 400 }],
      ['research', { x: -50, y: -20 }],
    ]),
  );

  const places = stagePlaces(placed, WIDE);

  expect(places.get('research')).toEqual({ x: -50, y: -20 });
  expect(places.get('branch')).toEqual({ x: 54, y: -20 });
  expect(places.get('implement')).toEqual({ x: 600, y: 400 });
  // Validate follows implement, wherever it was put.
  expect(places.get('validate')).toEqual({ x: 704, y: 400 });
});

it('steps a stage without a place down a row rather than onto a placed one', () => {
  // Everything placed as drawn, then a stage added: it goes after the last, not on Add stage's spot.
  const all = placeStages(stages(), stagePlaces(stages(), WIDE));
  const added = addStage(all);
  const places = stagePlaces(added.stages, WIDE);

  expect(places.get(added.id)).toEqual({ x: 832, y: 0 });
  expect(places.get(ADD_NODE)).toEqual({ x: 936, y: 0 });

  // A stage put right where the next would go pushes that one down.
  const crowded = placeStages(stages(), new Map([['research', { x: 104, y: 0 }]]));

  expect(stagePlaces(crowded, WIDE).get('branch')).toEqual({ x: 208, y: 0 });
  expect(stagePlaces(crowded, WIDE).get('reproduce')).toEqual({ x: 312, y: 0 });

  const blocked = placeStages(stages(), new Map([['reproduce', { x: 104, y: 0 }]]));

  expect(stagePlaces(blocked, WIDE).get('branch')).toEqual({ x: 104, y: 320 });
});

it('Tidy up puts every stage back on the rail', () => {
  const moved = placeStages(stages(), new Map([['review', { x: 900, y: 900 }]]));

  expect(stagePlaces(tidyStages(moved), WIDE)).toEqual(stagePlaces(stages(), WIDE));
});

it('draws a numbered node per stage with its tags, the picked one selected, then Add stage', () => {
  const places = stagePlaces(stages(), WIDE);
  const nodes = canvasNodes(stages(), 'review', { places, editable: true, onAdd: () => {} });

  expect(nodes.map((node) => node.id)).toEqual([...(ids(stages()) ?? []), ADD_NODE]);

  const reproduce = nodes[2];

  expect(reproduce?.type === 'stage' && reproduce.data).toMatchObject({
    number: 3,
    label: 'Reproduce',
    tags: [{ label: 'Can skip' }, { label: 'Worktree', kind: 'worktree' }],
  });
  expect(nodes.filter((node) => node.selected).map((node) => node.id)).toEqual(['review']);
  expect(nodes.every((node) => node.deletable === false)).toBe(true);
  // Research and branch are read-only, so implement is the first with somewhere to go back to.
  expect(nodes.slice(0, 4).map((node) => node.type === 'stage' && node.data.canGoBack)).toEqual([
    false,
    false,
    false,
    true,
  ]);

  const locked = canvasNodes(stages(), 'review', { places, editable: false, onAdd: () => {} });

  expect(locked.some((node) => node.draggable || node.connectable)).toBe(false);
});

it('draws the main line, a skip arc over each stage that can be left out, and the picked arcs', () => {
  const edges = canvasEdges(stages(), 'review', true);
  const kind = (name: string) => edges.filter((edge) => edge.data?.kind === name);

  expect(kind('next').map((edge) => `${edge.source}>${edge.target}`)).toEqual([
    'research>branch',
    'branch>reproduce',
    'reproduce>implement',
    'implement>validate',
    'validate>review',
    'review>publish',
    'publish>babysit',
  ]);
  expect(kind('skip').map((edge) => `${edge.source}>${edge.target}`)).toEqual(['branch>implement']);
  expect(kind('back').map((edge) => `${edge.source}>${edge.target}`)).toEqual([
    'review>implement',
    'review>validate',
  ]);
  // Only the ways back can be picked and removed.
  expect(edges.filter((edge) => edge.deletable).map((edge) => edge.data?.kind)).toEqual([
    'back',
    'back',
  ]);
  expect(kind('back').every((edge) => edge.focusable)).toBe(true);
  expect(canvasEdges(stages(), 'research', true).some((edge) => edge.data?.kind === 'back')).toBe(
    false,
  );
});

it('a next line drawn to a stage moves it straight after, keeping ways back that stay earlier', () => {
  const moved = connectedStages(stages(), {
    source: 'implement',
    sourceHandle: HANDLE.next,
    target: 'review',
  });

  expect(ids(moved)?.slice(3, 6)).toEqual(['implement', 'review', 'validate']);
  expect(back(moved, 'review')).toEqual(['implement']);

  // A stage that's already next, itself, or one that isn't there are refused.
  for (const target of ['validate', 'implement', 'gone'])
    expect(
      connectedStages(stages(), { source: 'implement', sourceHandle: HANDLE.next, target }),
    ).toBeUndefined();
});

it('a back line drawn to an earlier stage that changes files adds it, and others are refused', () => {
  const added = connectedStages(stages(), {
    source: 'validate',
    sourceHandle: HANDLE.back,
    target: 'reproduce',
  });

  expect(back(added, 'validate')).toEqual(['reproduce', 'implement']);

  // Read-only, later, already there, itself, and from an anchor rather than a handle.
  for (const [target, sourceHandle] of [
    ['branch', HANDLE.back],
    ['publish', HANDLE.back],
    ['implement', HANDLE.back],
    ['validate', HANDLE.back],
    ['reproduce', HANDLE.top],
  ])
    expect(connectedStages(stages(), { source: 'validate', sourceHandle, target })).toBeUndefined();
});

it('removes a way back, and nothing else, when its line is removed', () => {
  const [toImplement] = canvasEdges(stages(), 'review', true).filter(
    (edge) => edge.data?.kind === 'back',
  );

  if (!toImplement) throw new Error('No way back drawn.');

  expect(back(withoutLine(stages(), toImplement), 'review')).toEqual(['validate']);

  const [mainLine] = canvasEdges(stages(), 'review', true);

  if (!mainLine) throw new Error('No main line drawn.');

  expect(withoutLine(stages(), mainLine)).toBeUndefined();
});

it('arcs rise over the stages and come down onto the one they point at', () => {
  const arc = linePath('back', { sourceX: 600, sourceY: 0, targetX: 300, targetY: 0 }, 80);

  expect(arc.path).toBe('M 588 -3 C 588 -83, 312 -89, 312 -9');
  expect(arc.head).toBe('M 312 0 L 307.5 -9 L 316.5 -9 Z');

  const next = linePath('next', { sourceX: 76, sourceY: 28, targetX: 104, targetY: 28 }, 0);

  expect(next.head).toBe('M 97 28 L 89 23.5 L 89 32.5 Z');
});

it("reads React Flow's changes: sizes, the stage picked, drags under way and ended", () => {
  const read = readNodeChanges([
    { type: 'dimensions', id: 'review', dimensions: { width: 96, height: 140 } },
    { type: 'select', id: 'research', selected: false },
    { type: 'select', id: 'review', selected: true },
    { type: 'select', id: ADD_NODE, selected: true },
    { type: 'position', id: 'review', position: { x: 10, y: 20 }, dragging: true },
    { type: 'position', id: 'validate', position: { x: 30, y: 40 }, dragging: false },
    { type: 'position', id: 'publish', dragging: false },
  ]);

  expect(read.sizes.get('review')).toEqual({ width: 96, height: 140 });
  expect(read.picked).toBe('review');
  expect([...read.moving]).toEqual([['review', { x: 10, y: 20 }]]);
  expect([...read.ended]).toEqual([['validate', { x: 30, y: 40 }]]);
});

it("Tab reaches the picked stage's ways back straight after it, not before every stage", () => {
  const lines = ['back:review:implement', 'back:review:validate'];
  const tab = (from: string, back = false) => tabStop(stages(), 'review', lines, { from, back });

  expect(tab('review')).toBe('back:review:implement');
  expect(tab('back:review:implement')).toBe('back:review:validate');
  expect(tab('back:review:validate')).toBe('publish');
  expect(tab('publish', true)).toBe('back:review:validate');
  expect(tab('back:review:implement', true)).toBe('review');
  // Between stages, and with no ways back, the browser's own order already holds.
  expect(tab('implement')).toBeUndefined();
  expect(tabStop(stages(), 'babysit', [], { from: 'babysit', back: false })).toBeUndefined();
  expect(
    tabStop(stages(), 'babysit', ['back:babysit:publish'], {
      from: 'back:babysit:publish',
      back: false,
    }),
  ).toBe(ADD_NODE);
});

// The default's stages with Visor's split lane, as Orchestrator on shows them.
const forked = () => stagesDraft(withSplitLane(DEFAULT_WORKFLOW.stages));

it('forks the rail after the first stage, the split lane under the stages it stands in for', () => {
  const places = stagePlaces(forked(), 1440);
  const at = (id: string) => places.get(id);

  // Both lanes start a step and a gutter after Research, for the line down into the split lane.
  // Inside the lanes and after them the stages keep one step, with a gutter again before Validate
  // for the line back up, then Add stage.
  const step = 104 + LANE_GUTTER;

  expect(at('branch')).toEqual({ x: step, y: 0 });
  expect(at('implement')).toEqual({ x: step + 208, y: 0 });
  expect(at('split')).toEqual({ x: step, y: LANE_DROP });
  expect(at('combine')).toEqual({ x: step + 208, y: LANE_DROP });
  expect(at('validate')).toEqual({ x: 2 * step + 208, y: 0 });
  expect(at('babysit')).toEqual({ x: 2 * step + 520, y: 0 });
  expect(at(ADD_NODE)).toEqual({ x: 2 * step + 624, y: 0 });
  expect(canvasHeight(places)).toBe(310 + LANE_DROP);

  // Narrower, it wraps by steps, a row that starts needing no gutter, and a row the lane is in is
  // taller by its drop.
  const narrow = stagePlaces(forked(), 480);

  expect(narrow.get('combine')).toEqual({ x: 0, y: 320 + 2 * LANE_DROP });
  expect(narrow.get('validate')).toEqual({ x: step, y: 320 + LANE_DROP });
});

it('narrows the gutters to keep the rail on one row, and never leaves Add stage alone on one', () => {
  // A 1440px window's canvas: the whole gutter would push Add stage onto a row of its own, so both
  // gutters give way, though no further than the widest tags need.
  const fitted = stagePlaces(forked(), 1040);

  expect(
    ['research', 'branch', 'implement', 'validate', 'babysit', ADD_NODE].map((id) =>
      fitted.get(id),
    ),
  ).toEqual([
    { x: 0, y: 0 },
    { x: 104 + 32, y: 0 },
    { x: 104 + 32 + 208, y: 0 },
    { x: 2 * (104 + 32) + 208, y: 0 },
    { x: 2 * (104 + 32) + 520, y: 0 },
    { x: 2 * (104 + 32) + 624, y: 0 },
  ]);
  expect(LANE_GUTTER_MIN).toBeLessThan(32);

  // Narrower than that, the rail wraps, and Babysit goes along with Add stage.
  const wrapped = stagePlaces(forked(), 1031);

  expect([wrapped.get('publish')?.y, wrapped.get('babysit'), wrapped.get(ADD_NODE)]).toEqual([
    0,
    { x: 0, y: 320 + LANE_DROP },
    { x: 104, y: 320 + LANE_DROP },
  ]);
});

it('hangs a lane left where Visor puts it under the stages it stands in for, wherever they were put', () => {
  let column = 0;

  // Placed by hand with Orchestrator off, a step apart, so the lane wasn't there to make room for.
  const stages = forked().map((stage) =>
    stage.lane ? stage : { ...stage, position: { x: 104 * column++, y: 0 } },
  );

  const places = stagePlaces(stages, 1440);

  expect([places.get('split'), places.get('run'), places.get('combine')]).toEqual([
    { x: 104, y: LANE_DROP },
    { x: 208, y: LANE_DROP },
    { x: 312, y: LANE_DROP },
  ]);

  // The line back rises in what room there is, midway between Implement and Combine and Validate.
  const rejoin = canvasEdges(stages, undefined, true, places).find(
    (edge) => edge.id === 'next:combine:validate',
  );

  expect(rejoin?.data?.rise).toBe((312 + 96 + 416) / 2);
});

// The fork with only the `here` stages named, so its lane is longer or shorter than they are.
const forkedWith = (here: readonly string[]) =>
  forked().filter(
    (stage, index) =>
      index === 0 ||
      stage.lane ||
      !['branch', 'reproduce', 'implement'].includes(stage.id) ||
      here.includes(stage.id),
  );

it('keeps a longer split lane under the stages it stands in for, the rejoin waiting for its end', () => {
  const places = stagePlaces(forkedWith(['branch']), 1440);
  const at = (id: string) => places.get(id);

  // The lane runs on a step past Branch, and Validate waits a step and the gutter after its end.
  const step = 104 + LANE_GUTTER;

  expect([at('split'), at('run'), at('combine')]).toEqual([
    { x: step, y: LANE_DROP },
    { x: step + 104, y: LANE_DROP },
    { x: step + 208, y: LANE_DROP },
  ]);
  expect(at('branch')).toEqual({ x: step, y: 0 });
  expect(at('validate')).toEqual({ x: 2 * step + 208, y: 0 });
  expect(at(ADD_NODE)).toEqual({ x: 2 * step + 624, y: 0 });
  expect(canvasHeight(places)).toBe(310 + LANE_DROP);
});

it('hangs a shorter split lane under the first stages it stands in for, and rejoins the same', () => {
  const stages = forked().filter((stage) => stage.id !== 'combine');
  const places = stagePlaces(stages, 1440);

  expect(places.get('split')).toEqual({ x: 104 + LANE_GUTTER, y: LANE_DROP });
  expect(places.get('validate')).toEqual({ x: 208 + 2 * (104 + LANE_GUTTER), y: 0 });

  // The lines down into the lane and back up from it rise midway between the stages either side.
  const rising = canvasEdges(stages, undefined, true, places).filter(
    (edge) => edge.data?.rise !== undefined,
  );

  expect(rising.map((edge) => [edge.id, edge.data?.rise])).toEqual([
    ['next:research:split', (96 + 104 + LANE_GUTTER) / 2],
    ['next:run:validate', (208 + 104 + LANE_GUTTER + 96 + 208 + 2 * (104 + LANE_GUTTER)) / 2],
  ]);
});

it('draws the fork: the first stage into both lanes, each in order, both into Validate', () => {
  const next = canvasEdges(forked(), undefined, true)
    .filter((edge) => edge.data?.kind === 'next')
    .map((edge) => `${edge.source}>${edge.target}`);

  expect(next).toEqual([
    'research>branch',
    'branch>reproduce',
    'reproduce>implement',
    'implement>validate',
    'research>split',
    'split>run',
    'run>combine',
    'combine>validate',
    'validate>review',
    'review>publish',
    'publish>babysit',
  ]);
  expect(stageLinks(stagesDraft(DEFAULT_WORKFLOW.stages))).toHaveLength(7);
});

it('numbers both lanes on from the fork, and names each lane on its first stage', () => {
  const nodes = canvasNodes(forked(), undefined, {
    places: stagePlaces(forked(), 1440),
    editable: true,
    onAdd: () => {},
  });

  const node = (id: string) => nodes.find((each) => each.id === id);

  expect(node('branch')?.data).toMatchObject({ number: 2, lane: 'Do it here' });
  expect(node('split')?.data).toMatchObject({ number: 2, lane: 'Split it' });
  expect(node('run')?.data).not.toHaveProperty('lane');
  expect(node('validate')?.data).toMatchObject({ number: 5 });
  expect(node('run')?.ariaLabel).toStartWith('3. Run, Split it, Starts runs');
});

it('refuses a next line that would take a stage into the split lane or out of it', () => {
  const lane = forked();

  const next = (source: string, target: string) =>
    connectedStages(lane, { source, sourceHandle: HANDLE.next, target });

  expect(next('split', 'review')).toBeUndefined();
  expect(next('implement', 'combine')).toBeUndefined();
  expect(ids(next('combine', 'review'))?.slice(6, 8)).toEqual(['combine', 'review']);
});
