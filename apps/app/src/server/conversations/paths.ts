import { isTaskKey } from '@visor/shared/tasks/local-tasks';
import { defineMiddleware } from 'hono/handler';

export const TICKET = '/tickets/:key';

export const knownKey = defineMiddleware(async (c, next) => {
  if (!isTaskKey(c.req.param('key') ?? '')) return c.notFound();

  await next();
});
