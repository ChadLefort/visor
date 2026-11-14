import { NewChatSchema } from '@visor/shared/chats';
import { MAX_IMAGE_BODY_BYTES } from '@visor/shared/images/attachments';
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

/** Removes a chat or task with what it left behind; mounted where conversation keys are checked. */
export const createChatRemovalRoutes = (remove: (key: string) => Promise<void>) =>
  new Hono<ApiEnv>().post(`${TICKET}/remove`, async (c) => {
    await remove(c.req.param('key'));

    return c.json({ ok: true } as const);
  });
