import * as z from 'zod/mini';

import { StartVmSchema } from '../chats/chats';
import {
  repeatHasDate,
  RevisionSchema,
  TODO_FIELDS,
  TODO_ID,
  TODO_LOOKUP_MAX,
  TODO_PAGE,
} from './todo-list';

export const TodoEditSchema = z
  .strictObject({ ...TODO_FIELDS, revision: RevisionSchema })
  .check(z.refine(repeatHasDate));

export type TodoEdit = z.infer<typeof TodoEditSchema>;

export const TodoRevisionSchema = z.strictObject({ revision: RevisionSchema });

export type TodoRevision = z.infer<typeof TodoRevisionSchema>;

export const TodoStartInputSchema = z.strictObject({
  revision: RevisionSchema,
  action: z.literal('run'),
  vm: StartVmSchema,
});

export type TodoStartInput = z.infer<typeof TodoStartInputSchema>;

export const TodoMoveSchema = z.strictObject({
  beforeId: z.nullable(z.string().check(z.regex(TODO_ID))),
});

export type TodoMove = z.infer<typeof TodoMoveSchema>;

export const TodoDoneQuerySchema = z.object({
  limit: z._default(z.coerce.number().check(z.int(), z.minimum(1), z.maximum(200)), TODO_PAGE),
  cursor: z.optional(z.string().check(z.maxLength(200))),
});

export type TodoDoneQuery = z.infer<typeof TodoDoneQuerySchema>;

const TodoIdSchema = z.string().check(z.regex(TODO_ID));

export const TodoLookupQuerySchema = z.object({
  ids: z.pipe(
    z.pipe(
      z.union([TodoIdSchema, z.array(TodoIdSchema)]),
      z.transform((ids) => (typeof ids === 'string' ? [ids] : ids)),
    ),
    z.array(TodoIdSchema).check(z.minLength(1), z.maxLength(TODO_LOOKUP_MAX)),
  ),
});
