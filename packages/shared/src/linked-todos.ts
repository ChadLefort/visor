// What one linked instance asks another about a to-do they both hold through sync: to start it
// there, as the owner pressed Start here, or how the work Start made there stands. Only the server
// speaks it, so it stays out of the modules the web imports.
import * as z from 'zod/mini';

import { KeySchema } from './link';
import { AttemptSchema, TODO_ID } from './todo-list';

const TodoIdSchema = z.string().check(z.regex(TODO_ID));

/**
 * `start` names the version of the to-do the owner pressed Start on, by when it was last changed,
 * since revisions are each instance's own. `attempt` is that press, the same on every retry of it,
 * and `repository` the project's repository by its origin remote, to find the checkout there.
 */
export const LinkedTodoRequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('start'),
    todo: TodoIdSchema,
    at: z.number(),
    attempt: AttemptSchema,
    repository: z.optional(z.string().check(z.maxLength(300))),
  }),
  z.object({ action: z.literal('look'), todo: TodoIdSchema }),
]);

export type LinkedTodoRequest = z.infer<typeof LinkedTodoRequestSchema>;

const TodoProgressSchema = z.union([
  z.object({ state: z.literal('not-started') }),
  z.object({ state: z.enum(['in-progress', 'needs-you']), key: KeySchema }),
]);

/**
 * The conversation Start made or found there, how the to-do's work stands there, or why it
 * refused, in plain words. A refusal is an answer, so an error means away or too old.
 */
export const LinkedTodoReplySchema = z.union([
  z.object({ refused: z.string().check(z.maxLength(2000)) }),
  z.object({ key: KeySchema }),
  z.object({ progress: TodoProgressSchema }),
]);

export type LinkedTodoReply = z.infer<typeof LinkedTodoReplySchema>;
