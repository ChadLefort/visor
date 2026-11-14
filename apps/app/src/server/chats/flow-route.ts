import {
  ITEM_LINKS_ERROR,
  ItemLinksSchema,
  RENAME_CHAT_ERROR,
  RenameChatSchema,
} from '@visor/shared/chats';
import { MoveToProjectSchema } from '@visor/shared/conversation';
import { Hono } from 'hono';

import { type ApiEnv, jsonBody } from '@/lib/http/middleware.server';
import { type FlowActions } from '@/server/chats/flow';
import { normalizedLinks } from '@/server/chats/links';
import { TICKET } from '@/server/conversations/paths';

export const createFlowRoutes = (app: FlowActions) =>
  new Hono<ApiEnv>()
    .post(
      `${TICKET}/move-to-project`,
      jsonBody(MoveToProjectSchema, { message: 'Choose one of your projects.' }),
      async (c) => c.json(await app.moveToProject(c.req.param('key'), c.req.valid('json'))),
    )
    .post(`${TICKET}/add-to-board`, async (c) =>
      c.json(await app.addChatToBoard(c.req.param('key'), c.var.session.owner), 201),
    )
    .post(`${TICKET}/continue-as-chat`, async (c) =>
      c.json(await app.continueAsChat(c.req.param('key'))),
    )
    .post(`${TICKET}/links`, jsonBody(ItemLinksSchema, { message: ITEM_LINKS_ERROR }), async (c) =>
      c.json(await app.link(c.req.param('key'), normalizedLinks(c.req.valid('json')))),
    )
    .post(
      `${TICKET}/title`,
      jsonBody(RenameChatSchema, { message: RENAME_CHAT_ERROR }),
      async (c) => c.json(await app.rename(c.req.param('key'), c.req.valid('json').title)),
    );
