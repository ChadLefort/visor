import { expect, test } from 'bun:test';

import { PlaceSchema } from '../order/order';
import { moveProject } from './project-order';
import cases from './project-order.fixtures.json';

test.each(cases.moves)('shared fixture: $name', ({ order, pinned, move, result }) => {
  expect(
    moveProject(order, pinned, { ...move, place: PlaceSchema.parse(move.place) }) ?? null,
  ).toEqual(result);
});
