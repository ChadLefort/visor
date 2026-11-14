import { Hono } from 'hono';

import { type ApiEnv, parsedBody } from '@/lib/http/middleware.server';

import {
  clearNotices,
  markCompletionViewed,
  parseClearNotices,
  parseCompletionView,
  parseSnooze,
  snoozeConversation,
} from './cleared';
import type { createNoticeContext } from './context';
import { parseNeedDismissals, updateNeedDismissals } from './need-dismissals';

export const createNoticeRoutes = (store: ReturnType<typeof createNoticeContext>) =>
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
      c.json(await updateNeedDismissals(store, c.req.valid('json'))),
    );

export type NoticesApp = ReturnType<typeof createNoticeRoutes>;
