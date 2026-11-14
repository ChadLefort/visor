import { isTaskKey } from '@visor/shared/tasks/local-tasks';
import { createMiddleware } from 'hono/factory';

export const TICKET = '/tickets/:key';

// A conversation's key, like PROJ-123 or a task's or chat's id; anything else isn't one.
export const knownKey = createMiddleware(async (c, next) => {
  if (!isTaskKey(c.req.param('key') ?? '')) return c.notFound();

  await next();
});
