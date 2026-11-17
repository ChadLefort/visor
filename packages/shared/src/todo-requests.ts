// What the to-do routes take besides a to-do itself, apart from `todo-list.ts` so the app's pages,
// which only read to-dos, don't load them.
import * as z from 'zod/mini';

import {
  repeatHasDate,
  RevisionSchema,
  TODO_FIELDS,
  TODO_ID,
  TODO_LOOKUP_MAX,
  TODO_PAGE,
} from './todo-list';

/** An edit sends the whole to-do, with the revision it was made from. */
export const TodoEditSchema = z
  .strictObject({ ...TODO_FIELDS, revision: RevisionSchema })
  .check(z.refine(repeatHasDate));

export type TodoEdit = z.infer<typeof TodoEditSchema>;

/** Deleting, completing or reopening a to-do names its current revision. */
export const TodoRevisionSchema = z.strictObject({ revision: RevisionSchema });

export type TodoRevision = z.infer<typeof TodoRevisionSchema>;

/**
 * Start names the revision pressed and what the press asks for: `run` starts the to-do's work at
 * once; `board` is the older "Start as workflow", a Board task that runs only when it's started on
 * the Board.
 */
export const TodoStartInputSchema = z.strictObject({
  revision: RevisionSchema,
  action: z.enum(['run', 'board']),
});

export type TodoStartInput = z.infer<typeof TodoStartInputSchema>;

/** Moves a to-do in the list, before another one or to the end. */
export const TodoMoveSchema = z.strictObject({
  beforeId: z.nullable(z.string().check(z.regex(TODO_ID))),
});

export type TodoMove = z.infer<typeof TodoMoveSchema>;

/** A page of completed to-dos, the latest completed first; `cursor` is the last page's `next`. */
export const TodoDoneQuerySchema = z.object({
  limit: z._default(z.coerce.number().check(z.int(), z.minimum(1), z.maximum(200)), TODO_PAGE),
  cursor: z.optional(z.string().check(z.maxLength(200))),
});

export type TodoDoneQuery = z.infer<typeof TodoDoneQuerySchema>;

const TodoIdSchema = z.string().check(z.regex(TODO_ID));

/**
 * To-dos by id, open or completed, for a page that names one the dashboard doesn't carry. One the
 * answer leaves out was deleted; a completed one is still there.
 */
export const TodoLookupQuerySchema = z.object({
  ids: z.pipe(
    z.pipe(
      z.union([TodoIdSchema, z.array(TodoIdSchema)]),
      z.transform((ids) => (typeof ids === 'string' ? [ids] : ids)),
    ),
    z.array(TodoIdSchema).check(z.minLength(1), z.maxLength(TODO_LOOKUP_MAX)),
  ),
});
