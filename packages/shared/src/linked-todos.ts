// What one linked instance asks another about todos they both hold through sync: to start one
// there, as the owner pressed Start here, or how the work Start made there stands for each. Only the
// server speaks it, so it stays out of the modules the web imports.
import * as z from 'zod/mini';

import { KeySchema } from './link';
import { AttemptSchema, TODO_ID } from './todo-list';

const TodoIdSchema = z.string().check(z.regex(TODO_ID));

/** As many todos as one look asks about; a longer list goes in several. */
export const LOOK_MAX = 1000;

/**
 * `start` names the version of the todo the owner pressed Start on, by when it was last changed,
 * since revisions are each instance's own. `attempt` is that press, the same on every retry of it,
 * `repository` the project's repository by its origin remote, to find the checkout there, and
 * `record` the asking instance's synced record of the todo, for one a round of sync hasn't reached.
 * `look` asks after several todos at once; `alone` asks for this instance's own runs only, as one
 * instance asks for another, so no look ever asks onward.
 */
export const LinkedTodoRequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('start'),
    todo: TodoIdSchema,
    at: z.number(),
    attempt: AttemptSchema,
    repository: z.optional(z.string().check(z.maxLength(300))),
    record: z.optional(z.object({ id: TodoIdSchema, at: z.number(), value: z.unknown() })),
  }),
  z.object({
    action: z.literal('look'),
    todos: z.array(TodoIdSchema).check(z.minLength(1), z.maxLength(LOOK_MAX)),
    alone: z.optional(z.literal(true)),
  }),
]);

export type LinkedTodoRequest = z.infer<typeof LinkedTodoRequestSchema>;

const InstanceSchema = z.url({ protocol: /^https$/ });

// How a todo's work stands there, or on a third instance it names, or unknown on an instance it
// asked to start it that doesn't answer it.
const TodoProgressSchema = z.union([
  z.object({ state: z.literal('not-started') }),
  z.object({
    state: z.enum(['in-progress', 'needs-you', 'finished']),
    key: KeySchema,
    on: z.optional(InstanceSchema),
  }),
  z.object({ state: z.literal('unknown'), on: InstanceSchema }),
]);

/**
 * The conversation Start made or found there, how each todo's work stands there by its id, or why
 * it refused, in plain words. A refusal is an answer, so an error means away or too old.
 */
export const LinkedTodoReplySchema = z.union([
  z.object({ refused: z.string().check(z.maxLength(2000)) }),
  z.object({
    key: KeySchema,
    state: z.optional(z.enum(['in-progress', 'needs-you', 'finished'])),
  }),
  z.object({ progress: z.record(TodoIdSchema, TodoProgressSchema) }),
]);

export type LinkedTodoReply = z.infer<typeof LinkedTodoReplySchema>;

export type LinkedTodoProgress = z.infer<typeof TodoProgressSchema>;
