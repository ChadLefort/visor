import * as z from 'zod/mini';

import { moveWithin, PlaceSchema } from '../order/order';
import { DirectorySchema } from './projects';

export const MoveProjectSchema = z.strictObject({
  path: DirectorySchema,
  target: DirectorySchema,
  place: PlaceSchema,
});

export type ProjectMove = z.infer<typeof MoveProjectSchema>;

export const pinGroups = (order: readonly string[], pinned: readonly string[]) => [
  order.filter((path) => pinned.includes(path)),
  order.filter((path) => !pinned.includes(path)),
];

export const moveProject = (
  order: readonly string[],
  pinned: readonly string[],
  { path, ...placement }: ProjectMove,
) => moveWithin(pinGroups(order, pinned), path, placement)?.flat();
