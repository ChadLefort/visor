import { expect, test } from 'bun:test';

import { dropMove, moveProject, stepMove } from './project-order';
import type { ProjectMove } from './project-order';
import cases from './project-order.fixtures.json';

const place = (value: string): ProjectMove['place'] => (value === 'after' ? 'after' : 'before');

test.each(cases.moves)('shared fixture: $name', ({ order, pinned, move, result }) => {
  expect(moveProject(order, pinned, { ...move, place: place(move.place) }) ?? null).toEqual(result);
});

test.each(cases.drops)('shared fixture: $name', ({ order, path, target, place: landing }) => {
  expect(dropMove(order, path, target)).toEqual({ path, target, place: place(landing) });
});

test.each(cases.steps)('shared fixture: $name', ({ order, pinned, path, step, move }) => {
  expect(move).toEqual(stepMove(order, pinned, path, step < 0 ? -1 : 1) ?? null);
});
