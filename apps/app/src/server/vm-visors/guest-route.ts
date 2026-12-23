import { NewChatSchema } from '@visor/shared/chats/chats';
import { CHAT_ORIGINS } from '@visor/shared/chats/ticket';
import { MAX_IMAGE_BODY_BYTES } from '@visor/shared/images/attachments';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';
import { Hono } from 'hono';
import * as z from 'zod/mini';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import type { ChatStarter } from '~/server/chats/actions';
import type { CronRunChats } from '~/server/crons/run-chats';
import { GivenDefinitionsSchema } from '~/server/instructions/given-definitions';
import type { GivenDefinitions } from '~/server/instructions/given-definitions';
import { GivenMemoriesSchema } from '~/server/memory/given';
import type { GivenMemoryStore } from '~/server/memory/given';
import { GivenModelsSchema } from '~/server/models/given-models';

export const GUEST_CHATS_PATH = '/api/vm/chats';

export const GUEST_MODELS_PATH = '/api/vm/models';

export const GUEST_RUNS_PATH = '/api/vm/runs';

export const GUEST_MEMORY_PATH = '/api/vm/memory';

export const GUEST_SUBAGENTS_PATH = '/api/vm/subagents';

export const GUEST_COUNCILS_PATH = '/api/vm/councils';

export const GUEST_MEMORY_EVENT = 'vm-memory';

const GIVEN_BYTES = 16 * 1024 * 1024;

const KeySchema = z.string().check(z.refine(isTaskKey));

const RUN_TEXT = {
  description: z.string(),
  archives: z.boolean(),
  ownersPrompt: z.optional(z.literal(true)),
};

export const GuestChatSchema = z.object({
  key: KeySchema,
  chat: NewChatSchema,
  asides: z.optional(z.array(z.string())),
  fromOwner: z.optional(z.literal(true)),
  origin: z.optional(z.enum(CHAT_ORIGINS)),
  run: z.optional(z.object({ ...RUN_TEXT, title: z.string() })),
});

const GuestRunSchema = z.object({
  ...RUN_TEXT,
  chat: KeySchema,
  id: z.string(),
  asides: z.array(z.string()),
});

export type ForHost = {
  startChat: ChatStarter;
  runs: CronRunChats;
  keepModels: (given: z.infer<typeof GivenModelsSchema>) => Promise<void>;
  keepSubagents: (given: GivenDefinitions) => Promise<void>;
  keepCouncils: (given: GivenDefinitions) => Promise<void>;
  memory: Pick<GivenMemoryStore, 'keep' | 'watch'>;
};

export const createGuestRoutes = ({
  startChat,
  runs,
  keepModels,
  keepSubagents,
  keepCouncils,
  memory,
}: ForHost) =>
  new Hono<ApiEnv>()
    .put('/vm/models', jsonBody(GivenModelsSchema), async (c) => {
      await keepModels(c.req.valid('json'));

      return c.json({ ok: true });
    })
    .put('/vm/subagents', jsonBody(GivenDefinitionsSchema, { limit: GIVEN_BYTES }), async (c) => {
      await keepSubagents(c.req.valid('json'));

      return c.json({ ok: true });
    })
    .put('/vm/councils', jsonBody(GivenDefinitionsSchema, { limit: GIVEN_BYTES }), async (c) => {
      await keepCouncils(c.req.valid('json'));

      return c.json({ ok: true });
    })
    .put('/vm/memory', jsonBody(GivenMemoriesSchema, { limit: GIVEN_BYTES }), async (c) => {
      await memory.keep(c.req.valid('json'));

      return c.json({ ok: true });
    })
    .post('/vm/chats', jsonBody(GuestChatSchema, { limit: MAX_IMAGE_BODY_BYTES }), async (c) => {
      const { key, chat, asides = [], fromOwner, origin, run } = c.req.valid('json');
      const { owner } = c.var.session;

      if (run) {
        const { folder: project, agent } = chat;

        return c.json(await runs.start({ chat: key, asides, project, agent, ...run }, owner), 201);
      }

      const input = { ...chat, asides, ...(fromOwner ? { said: 'owner' as const } : {}) };

      return c.json(await startChat(input, owner, origin, {}, key), 201);
    })
    .post('/vm/runs', jsonBody(GuestRunSchema, { limit: MAX_IMAGE_BODY_BYTES }), async (c) => {
      await runs.send(c.req.valid('json'));

      return c.json({ sent: true });
    });
