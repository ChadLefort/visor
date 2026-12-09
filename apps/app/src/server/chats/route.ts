import { NewChatSchema, RemoveConversationSchema } from '@visor/shared/chats/chats';
import type { NewChatInput, RemovableRuns, RemoveConversation } from '@visor/shared/chats/chats';
import type { ConversationSnapshot, ModelCatalog } from '@visor/shared/chats/conversation';
import { messageIntent, sentWith } from '@visor/shared/composer/mentions';
import type { MentionInstance } from '@visor/shared/composer/mentions';
import { MAX_IMAGE_BODY_BYTES } from '@visor/shared/images/attachments';
import { RequestError } from '@visor/shared/responses';
import { Hono } from 'hono';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { TICKET } from '~/server/conversations/paths';

import { NEW_CHAT_ERROR } from './actions';
import type { ChatStarter } from './actions';
import { sideChatContext } from './side-chat';

type ChatRoutesApp = {
  createChat: ChatStarter;
  snapshot: (key: string) => Promise<Pick<ConversationSnapshot, 'ticket' | 'messages'>>;
  instances: () => readonly MentionInstance[];
  models: () => Promise<Pick<ModelCatalog, 'models' | 'hidden'>>;
};

const typedFields = async (
  app: ChatRoutesApp,
  { content, agent }: Pick<NewChatInput, 'content' | 'agent'>,
) => {
  if (!content.includes('@')) return {};

  const { models, hidden } = await app.models();

  return sentWith(
    messageIntent(content, { instances: app.instances(), models, hidden }, agent?.thinkingLevel),
  );
};

export const createChatRoutes = (app: ChatRoutesApp) =>
  new Hono<ApiEnv>().post(
    '/chats',
    jsonBody(NewChatSchema, { message: NEW_CHAT_ERROR, limit: MAX_IMAGE_BODY_BYTES }),
    async (c) => {
      const { sideOf, readMentions, ...input } = c.req.valid('json');
      const context = sideOf ? sideChatContext(await app.snapshot(sideOf)) : input.context;

      const { agent, ...typed } = readMentions ? await typedFields(app, input) : {};

      return c.json(
        await app.createChat(
          { ...typed, ...input, ...(agent ? { agent } : {}), ...(context ? { context } : {}) },
          c.var.session.owner,
        ),
        201,
      );
    },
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

      if (!body.success) {
        throw new RequestError('invalid-request', 'Say whether its runs go too.');
      }

      const stayed = await app.remove(c.req.param('key'), body.data);

      return c.json({ ok: true as const, stayed });
    });
