import { expect, test } from 'bun:test';

import { dropPlacement, moveWithin, rowDrop, stepPlacement } from './order';
import type { Place } from './order';
import cases from './order.fixtures.json';

const place = (value: string): Place => (value === 'after' ? 'after' : 'before');

const placed = (placement: { target: string; place: string } | null) =>
  placement && { ...placement, place: place(placement.place) };

test.each(cases.moves)(
  'shared fixture: $name',
  ({ groups, item, target, place: landing, result }) => {
    expect(moveWithin(groups, item, { target, place: place(landing) }) ?? null).toEqual(result);
  },
);

test.each(cases.drops)('shared fixture: $name', ({ groups, item, target, placement }) => {
  expect(dropPlacement(groups, item, target) ?? null).toEqual(placed(placement));
});

test.each(cases.steps)('shared fixture: $name', ({ groups, item, step, placement }) => {
  expect(stepPlacement(groups, item, step < 0 ? -1 : 1) ?? null).toEqual(placed(placement));
});

test.each(cases.rowDrops)(
  'shared fixture: $name',
  ({ pinned, sections, item, target, placement }) => {
    expect(rowDrop(pinned, sections, item, target) ?? null).toEqual(placed(placement));
  },
);
