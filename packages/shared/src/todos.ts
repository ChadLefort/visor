import * as z from 'zod/mini';

export const ConversationTodoSchema = z.strictObject({
  id: z.string().check(z.regex(/^[\w-]{1,40}$/)),
  subject: z.string().check(
    z.refine((value) => value.trim().length > 0),
    z.maxLength(240),
  ),
  status: z.enum(['pending', 'in_progress', 'completed']),
  detail: z.optional(z.string().check(z.maxLength(2000))),
});

export type ConversationTodo = z.infer<typeof ConversationTodoSchema>;

export const ConversationTodosSchema = z.array(ConversationTodoSchema).check(
  z.maxLength(50),
  z.refine((todos) => new Set(todos.map((item) => item.id)).size === todos.length),
);
