import { Hono } from 'hono';

import { parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import {
  clearNotices,
  markCompletionViewed,
  parseClearNotices,
  parseCompletionView,
  parseSnooze,
  snoozeConversation,
} from './cleared';
import type { NoticeContext } from './context';
import { parseNeedDismissals } from './need-dismissals';

export const createNoticeRoutes = (store: NoticeContext) =>
  new Hono<ApiEnv>()
    .post('/conversations/snooze', parsedBody(parseSnooze), async (c) =>
      c.json(await snoozeConversation(store, c.req.valid('json'))),
    )
    .post('/conversations/seen', parsedBody(parseCompletionView), async (c) =>
      c.json(await markCompletionViewed(store, c.req.valid('json'))),
    )
    .post('/notifications/clear', parsedBody(parseClearNotices), async (c) =>
      c.json(await clearNotices(store, c.req.valid('json'))),
    )
    .post('/needs/dismissals', parsedBody(parseNeedDismissals), async (c) =>
      c.json(await store.dismissals.change(c.req.valid('json'))),
    );

export type NoticesApp = ReturnType<typeof createNoticeRoutes>;
