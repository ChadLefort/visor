import { NewChatSchema } from '@visor/shared/chats/chats';
import { CHAT_ORIGINS } from '@visor/shared/chats/ticket';
import { MAX_IMAGE_BODY_BYTES } from '@visor/shared/images/attachments';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';
import { Hono } from 'hono';
import * as z from 'zod/mini';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import type { ChatStarter } from '~/server/chats/actions';

export const GUEST_CHATS_PATH = '/api/vm/chats';

export const GuestChatSchema = z.object({
  key: z.string().check(z.refine(isTaskKey)),
  chat: NewChatSchema,
  asides: z.optional(z.array(z.string())),
  fromOwner: z.optional(z.literal(true)),
  origin: z.optional(z.enum(CHAT_ORIGINS)),
});

export const createGuestRoutes = (startChat: ChatStarter) =>
  new Hono<ApiEnv>().post(
    '/vm/chats',
    jsonBody(GuestChatSchema, { limit: MAX_IMAGE_BODY_BYTES }),
    async (c) => {
      const { key, chat, asides, fromOwner, origin } = c.req.valid('json');

      const input = {
        ...chat,
        ...(asides ? { asides } : {}),
        ...(fromOwner ? { fromOwner } : {}),
      };

      return c.json(await startChat(input, c.var.session.owner, origin, {}, key), 201);
    },
  );
