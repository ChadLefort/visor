import { NewChatSchema, RemoveConversationSchema } from '@visor/shared/chats/chats';
import type { RemovableRuns, RemoveConversation } from '@visor/shared/chats/chats';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { sideChatContext } from '@visor/shared/chats/side-chat';
import { messageIntent } from '@visor/shared/composer/mentions';
import type { MentionInstance } from '@visor/shared/composer/mentions';
import { MAX_IMAGE_BODY_BYTES } from '@visor/shared/images/attachments';
import { WorkflowControlError } from '@visor/shared/responses';
import { Hono } from 'hono';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { TICKET } from '~/server/conversations/paths';

import { NEW_CHAT_ERROR } from './actions';
import type { ChatStarter } from './actions';

export const createChatRoutes = (app: {
  createChat: ChatStarter;
  snapshot: (key: string) => Promise<Pick<ConversationSnapshot, 'ticket' | 'messages'>>;
  instances: () => readonly MentionInstance[];
}) =>
  new Hono<ApiEnv>().post(
    '/chats',
    jsonBody(NewChatSchema, { message: NEW_CHAT_ERROR, limit: MAX_IMAGE_BODY_BYTES }),
    async (c) => {
      const { sideOf, handOffMentioned, ...input } = c.req.valid('json');
      const context = sideOf ? sideChatContext(await app.snapshot(sideOf)) : input.context;

      const handOff =
        input.handOff ??
        (handOffMentioned
          ? messageIntent(input.content, { instances: app.instances(), models: [] }).handOff
          : undefined);

      return c.json(
        await app.createChat(
          { ...input, ...(context ? { context } : {}), ...(handOff ? { handOff } : {}) },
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
        throw new WorkflowControlError('invalid-request', 'Say whether its runs go too.');
      }

      const stayed = await app.remove(c.req.param('key'), body.data);

      return c.json({ ok: true as const, stayed });
    });
