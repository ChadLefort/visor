import * as z from 'zod/mini';

import { DirectorySchema } from './projects';

export const MoveProjectSchema = z.strictObject({
  path: DirectorySchema,
  target: DirectorySchema,
  place: z.enum(['before', 'after']),
});

export type ProjectMove = z.infer<typeof MoveProjectSchema>;

export const moveProject = (
  order: readonly string[],
  pinned: readonly string[],
  { path, target, place }: ProjectMove,
) => {
  if (path === target || !order.includes(path) || !order.includes(target)) return undefined;

  if (pinned.includes(path) !== pinned.includes(target)) return undefined;

  const rest = order.filter((item) => item !== path);

  return rest.toSpliced(rest.indexOf(target) + (place === 'after' ? 1 : 0), 0, path);
};

export const dropMove = (order: readonly string[], path: string, target: string): ProjectMove => ({
  path,
  target,
  place: order.indexOf(path) < order.indexOf(target) ? 'after' : 'before',
});

export const stepMove = (
  order: readonly string[],
  pinned: readonly string[],
  path: string,
  step: -1 | 1,
): ProjectMove | undefined => {
  const target = order[order.indexOf(path) + step];

  if (!order.includes(path) || target === undefined) return undefined;

  const move = { path, target, place: step < 0 ? 'before' : 'after' } as const;

  return moveProject(order, pinned, move) && move;
};
