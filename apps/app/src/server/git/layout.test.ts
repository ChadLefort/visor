import { expect, test } from 'bun:test';

import { emptyLanes, layOut } from './layout';

const lines = (row: ReturnType<typeof layOut>) =>
  row.segments.map(({ from, to, half }) => `${half} ${from}>${to}`).toSorted();

test('a merge opens a lane for its second parent, which closes where the lines meet again', () => {
  const state = emptyLanes();

  const rows = [
    layOut(state, { id: 'merge', parents: ['a', 'b'] }, 12),
    layOut(state, { id: 'b', parents: ['base'] }, 12),
    layOut(state, { id: 'a', parents: ['base'] }, 12),
    layOut(state, { id: 'base', parents: [] }, 12),
  ];

  expect(rows.map((row) => row.lane)).toEqual([0, 1, 0, 0]);
  expect(rows.map(lines)).toEqual([
    ['bottom 0>0', 'bottom 0>1'],
    ['bottom 0>0', 'bottom 1>1', 'top 0>0', 'top 1>1'],
    ['bottom 0>0', 'bottom 1>0', 'top 0>0', 'top 1>1'],
    ['top 0>0'],
  ]);
  expect(state.lanes).toEqual([]);
});

test('a line keeps its colour down the graph, and a new line takes the next one', () => {
  const state = emptyLanes();
  const merge = layOut(state, { id: 'merge', parents: ['a', 'b'] }, 12);
  const side = layOut(state, { id: 'b', parents: ['a'] }, 12);
  const main = layOut(state, { id: 'a', parents: [] }, 12);

  expect([merge.color, side.color, main.color]).toEqual(['blue', 'green', 'blue']);
});

test('lanes past the cap fold into its last column, which counts what it holds', () => {
  const state = emptyLanes();

  // Four tips side by side, each with a parent of its own.
  const tips = ['a', 'b', 'c', 'd'].map((id) =>
    layOut(state, { id, parents: [`${id}-parent`] }, 3),
  );

  const root = layOut(state, { id: 'a-parent', parents: [] }, 3);

  expect(tips.map((row) => row.lane)).toEqual([0, 1, 2, 2]);
  expect(tips.at(-1)?.hidden).toBe(2);
  expect(Math.max(...tips.flatMap((row) => row.segments.flatMap((s) => [s.from, s.to])))).toBe(2);
  expect(root.lane).toBe(0);
});
