import {
  NewChatPlaceSchema,
  NewChatSchema,
  RemoveConversationSchema,
} from '@visor/shared/chats/chats';
import type { NewChatInput, RemovableRuns, RemoveConversation } from '@visor/shared/chats/chats';
import type { ConversationSnapshot, ModelCatalog } from '@visor/shared/chats/conversation';
import { messageIntent, sentWith } from '@visor/shared/composer/mentions';
import type { MentionAgentDefinition, MentionInstance } from '@visor/shared/composer/mentions';
import { MAX_IMAGE_BODY_BYTES } from '@visor/shared/images/attachments';
import { RequestError } from '@visor/shared/responses';
import type { RunsIn } from '@visor/shared/vms/runs-in';
import { Hono } from 'hono';

import { jsonBody, queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { TICKET } from '~/server/conversations/paths';
import type { NewChatPlace } from '~/server/vm-visors/runs-in';

import { NEW_CHAT_ERROR } from './actions';
import type { ChatStarter } from './actions';
import { sideChatContext } from './side-chat';

type ChatRoutesApp = {
  createChat: ChatStarter;
  runsIn: (place: NewChatPlace) => Promise<RunsIn>;
  inVm: (key: string) => Promise<boolean>;
  snapshot: (key: string) => Promise<Pick<ConversationSnapshot, 'ticket' | 'messages'>>;
  vmOf: (key: string) => Promise<string | undefined>;
  vmFor: (input: NewChatInput) => Promise<string | null | undefined>;
  instances: (vm?: string) => readonly MentionInstance[];
  models: () => Promise<Pick<ModelCatalog, 'models' | 'hidden'>>;
  projects: () => Promise<readonly string[]>;
  definitions: (project?: string) => Promise<readonly MentionAgentDefinition[]>;
};

// oxlint-disable-next-line visor/comments -- mirrors where the web's new chat reads subagents
// A project's own subagents count beside the global ones, as in the web's new chat; any other
// folder has the global ones alone.
const projectDefinitions = async (app: ChatRoutesApp, folder?: string) =>
  app.definitions(folder && (await app.projects()).includes(folder) ? folder : undefined);

const typedFields = async (
  app: ChatRoutesApp,
  {
    content,
    agent,
    folder,
    fileMentions,
  }: Pick<NewChatInput, 'content' | 'agent' | 'folder' | 'fileMentions'>,
  startsIn: () => Promise<string | undefined>,
) => {
  if (!content.includes('@')) return {};

  const [{ models, hidden }, definitions, vm] = await Promise.all([
    app.models(),
    projectDefinitions(app, folder),
    startsIn(),
  ]);

  return sentWith(
    messageIntent(
      content,
      {
        instances: app.instances(vm),
        models,
        hidden,
        definitions,
        files: fileMentions?.map(({ path }) => path),
      },
      agent?.thinkingLevel,
    ),
  );
};

export const createChatRoutes = (app: ChatRoutesApp) =>
  new Hono<ApiEnv>()
    .get('/chats/runs-in', queryOf(NewChatPlaceSchema), async (c) =>
      c.json(await app.runsIn(c.req.valid('query'))),
    )
    .post(
      '/chats',
      jsonBody(NewChatSchema, { message: NEW_CHAT_ERROR, limit: MAX_IMAGE_BODY_BYTES }),
      async (c) => {
        const { sideOf, readMentions, ...input } = c.req.valid('json');
        const besideVmChat = sideOf !== undefined && (await app.inVm(sideOf));
        const besideIn = async () => (besideVmChat ? app.vmOf(sideOf) : undefined);
        const beside = besideVmChat ? { sideOf } : { vm: null };

        const context =
          sideOf && !besideVmChat ? sideChatContext(await app.snapshot(sideOf)) : input.context;

        const startsIn = async () =>
          sideOf === undefined ? ((await app.vmFor(input)) ?? undefined) : besideIn();

        const { agent, ...typed } = readMentions ? await typedFields(app, input, startsIn) : {};

        return c.json(
          await app.createChat(
            {
              ...typed,
              ...input,
              ...(agent ? { agent } : {}),
              ...(context ? { context } : {}),
              ...(sideOf ? beside : {}),
              said: 'owner',
            },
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
