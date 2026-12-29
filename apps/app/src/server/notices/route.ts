import { CompletionViewSchema } from '@visor/shared/home/completion-views';
import { NeedDismissalsRequestSchema } from '@visor/shared/needs-you/needs-you-dismissals';
import { Hono } from 'hono';

import { jsonBody, parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import {
  clearNotices,
  ClearNoticesSchema,
  markCompletionViewed,
  parseSnooze,
  snoozeConversation,
} from './cleared';
import type { NoticeContext } from './context';

export const createNoticeRoutes = (store: NoticeContext) =>
  new Hono<ApiEnv>()
    .post('/conversations/snooze', parsedBody(parseSnooze), async (c) =>
      c.json(await snoozeConversation(store, c.req.valid('json'))),
    )
    .post(
      '/conversations/seen',
      jsonBody(CompletionViewSchema, { message: 'Provide the finished response to mark viewed.' }),
      async (c) => c.json(await markCompletionViewed(store, c.req.valid('json'))),
    )
    .post(
      '/notifications/clear',
      jsonBody(ClearNoticesSchema, { message: 'Provide the notices to clear.' }),
      async (c) => c.json(await clearNotices(store, c.req.valid('json'))),
    )
    .post(
      '/needs/dismissals',
      jsonBody(NeedDismissalsRequestSchema, { message: 'Provide the Needs you rows to change.' }),
      async (c) => c.json(await store.dismissals.change(c.req.valid('json'))),
    );

export type NoticesApp = ReturnType<typeof createNoticeRoutes>;
