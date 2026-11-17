import {
  NewChatSchema,
  type RemovableRuns,
  type RemoveConversation,
  RemoveConversationSchema,
} from '@visor/shared/chats';
import { MAX_IMAGE_BODY_BYTES } from '@visor/shared/images/attachments';
import { WorkflowControlError } from '@visor/shared/responses';
import { Hono } from 'hono';

import { type ApiEnv, jsonBody } from '@/lib/http/middleware.server';
import { TICKET } from '@/server/conversations/paths';

import { type ChatStarter, NEW_CHAT_ERROR } from './actions';

export const createChatRoutes = (app: { createChat: ChatStarter }) =>
  new Hono<ApiEnv>().post(
    '/chats',
    jsonBody(NewChatSchema, { message: NEW_CHAT_ERROR, limit: MAX_IMAGE_BODY_BYTES }),
    async (c) => c.json(await app.createChat(c.req.valid('json'), c.var.session.owner), 201),
  );

/**
 * Removes a chat or task with what it left behind, and with `runs` a split's runs with it; mounted
 * where conversation keys are checked. A request with no body keeps the runs.
 */
export const createChatRemovalRoutes = (app: {
  remove: (key: string, options?: RemoveConversation) => Promise<string[]>;
  removableRuns: (key: string) => Promise<RemovableRuns>;
}) =>
  new Hono<ApiEnv>()
    // What its Remove would take with it, for the dialog to name.
    .get(`${TICKET}/remove`, async (c) => c.json(await app.removableRuns(c.req.param('key'))))
    .post(`${TICKET}/remove`, async (c) => {
      const body = RemoveConversationSchema.safeParse(await c.req.json().catch(() => ({})));

      if (!body.success)
        throw new WorkflowControlError('invalid-request', 'Say whether its runs go too.');

      const stayed = await app.remove(c.req.param('key'), body.data);

      return c.json({ ok: true as const, stayed });
    });
