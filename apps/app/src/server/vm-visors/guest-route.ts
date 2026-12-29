import { NewChatSchema } from '@visor/shared/chats/chats';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import { CHAT_ORIGINS } from '@visor/shared/chats/ticket';
import { MAX_IMAGE_BODY_BYTES } from '@visor/shared/images/attachments';
import { LinkedReportSchema, PassedWordSchema } from '@visor/shared/link/link';
import { ModelChoiceSchema } from '@visor/shared/models/model-options';
import { Hono } from 'hono';
import * as z from 'zod/mini';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import type { ChatStarter } from '~/server/chats/actions';
import type { LinkedChats } from '~/server/chats/linked-chats';
import type { LinkedFromService } from '~/server/chats/linked-from';
import type { CronRunChats } from '~/server/crons/run-chats';
import { GivenDefinitionsSchema } from '~/server/instructions/given-definitions';
import type { GivenDefinitions } from '~/server/instructions/given-definitions';
import { GivenMemoriesSchema } from '~/server/memory/given';
import type { GivenMemoryStore } from '~/server/memory/given';
import {
  LinkedRunBundleRequestSchema,
  LinkedRunExecRequestSchema,
  LinkedRunRequestSchema,
} from '~/server/orchestration/linked-runs';
import type { PeerRuns } from '~/server/orchestration/peer-runs';
import { GivenProjectFilesSchema } from '~/server/project-files/given-files';
import type { GivenProjectFiles, TakenProjectFiles } from '~/server/project-files/given-files';
import { unsavedWork } from '~/server/repositories/unsaved';
import type { ModelCalls } from '~/server/vm-models/calls';
import { GivenModelsSchema } from '~/server/vm-models/offers';
import type { GivenModels } from '~/server/vm-models/offers';
import type { GivenPlaces } from '~/server/vm-outside/given-places';
import { GivenPlacesSchema } from '~/server/vm-outside/places';
import { AskAnswerSchema } from '~/server/vm-runs/asks';
import type { Asks } from '~/server/vm-runs/asks';
import { GuestTicketSchema } from '~/server/vm-tickets/admit';
import type { createTicketAdmitter } from '~/server/vm-tickets/admit';
import { TaskKeySchema } from '~/server/vm-tickets/ticket-asks';
import { receivedWord } from '~/server/workflow/owners-word';

export const GUEST_CHATS_PATH = '/api/vm/chats';

export const GUEST_TICKETS_PATH = '/api/vm/tickets';

export const GUEST_PROJECT_FILES_PATH = '/api/vm/project-files';

export const GUEST_MESSAGES_PATH = '/api/vm/messages';

export const GUEST_MODELS_PATH = '/api/vm/models';

export const GUEST_MODEL_CALLS_PATH = '/api/vm/model-calls';

export const GUEST_RUNS_PATH = '/api/vm/runs';

export const GUEST_MEMORY_PATH = '/api/vm/memory';

export const GUEST_SUBAGENTS_PATH = '/api/vm/subagents';

export const GUEST_COUNCILS_PATH = '/api/vm/councils';

export const GUEST_SPLIT_RUNS_PATH = '/api/vm/split-runs';

export const GUEST_COMMANDS_PATH = '/api/vm/commands';

export const GUEST_RUN_BUNDLES_PATH = '/api/vm/run-bundles';

export const GUEST_ASKS_PATH = '/api/vm/asks';

export const GUEST_PLACES_PATH = '/api/vm/places';

export const GUEST_REPORTS_PATH = '/api/vm/reports';

export const GUEST_UNSAVED_PATH = '/api/vm/unsaved';

export const GUEST_MEMORY_EVENT = 'vm-memory';

export const GUEST_ASKS_EVENT = 'vm-asks';

export const GUEST_MODEL_CALLS_EVENT = 'vm-model-calls';

const GIVEN_BYTES = 16 * 1024 * 1024;

const ASK_ANSWER_BYTES = 4 * 1024 * 1024;

const RUN_TEXT = {
  description: z.string(),
  archives: z.boolean(),
  ownersPrompt: z.optional(z.literal(true)),
  reportOnly: z.optional(z.literal(true)),
};

export const GuestChatSchema = z.object({
  key: TaskKeySchema,
  chat: NewChatSchema,
  asides: z.optional(z.array(z.string())),
  fromOwner: z.optional(z.literal(true)),
  word: z.optional(PassedWordSchema),
  origin: z.optional(z.enum(CHAT_ORIGINS)),
  limits: z.optional(
    z.object({ guarded: z.optional(z.literal(true)), sandboxed: z.optional(z.literal(true)) }),
  ),
  run: z.optional(z.object({ ...RUN_TEXT, title: z.string() })),
});

export const GuestMessageSchema = z.object({
  key: TaskKeySchema,
  content: z.string().check(z.minLength(1), z.maxLength(MAX_MESSAGE_LENGTH)),
  requestId: z.string().check(z.minLength(1), z.maxLength(300)),
  word: z.optional(PassedWordSchema),
  model: z.optional(ModelChoiceSchema),
});

const UnsavedAskSchema = z.object({ folder: z.string(), directories: z.array(z.string()) });

const GuestRunSchema = z.object({
  ...RUN_TEXT,
  chat: TaskKeySchema,
  id: z.string(),
  asides: z.array(z.string()),
});

const passedIn = <Request extends z.core.$ZodType<object>>(request: Request) =>
  z.object({ caller: z.object({ url: z.string(), name: z.string() }), request });

export type ForHost = {
  peerRuns: Pick<PeerRuns, 'runFor' | 'execFor' | 'bundleFor'>;
  asks: Asks;
  places: Pick<GivenPlaces, 'keep'>;
  reportFor: LinkedChats['reportFor'];
  startChat: ChatStarter;
  admitTicket: ReturnType<typeof createTicketAdmitter>;
  takeProjectFiles: (given: GivenProjectFiles) => Promise<TakenProjectFiles>;
  carryOn: LinkedFromService['send'];
  runs: CronRunChats;
  modelCalls: Pick<ModelCalls, 'waiting' | 'read' | 'answer' | 'watch'>;
  keepModels: (given: GivenModels) => Promise<void>;
  keepSubagents: (given: GivenDefinitions) => Promise<void>;
  keepCouncils: (given: GivenDefinitions) => Promise<void>;
  memory: Pick<GivenMemoryStore, 'keep' | 'watch'>;
};

type WorkOptions = Pick<ForHost, 'peerRuns' | 'asks' | 'places' | 'reportFor'>;

const workRoutes = ({ peerRuns, asks, places, reportFor }: WorkOptions) =>
  new Hono<ApiEnv>()
    .put('/vm/places', jsonBody(GivenPlacesSchema), async (c) => {
      await places.keep(c.req.valid('json'));

      return c.json({ ok: true });
    })
    .post('/vm/reports', jsonBody(passedIn(LinkedReportSchema)), async (c) => {
      const { caller, request } = c.req.valid('json');

      return c.json(await reportFor(caller, request));
    })
    .post('/vm/split-runs', jsonBody(passedIn(LinkedRunRequestSchema)), async (c) => {
      const { caller, request } = c.req.valid('json');

      return c.json(await peerRuns.runFor(caller, request));
    })
    .post('/vm/commands', jsonBody(passedIn(LinkedRunExecRequestSchema)), async (c) => {
      const { caller, request } = c.req.valid('json');

      return c.json(await peerRuns.execFor(caller, request));
    })
    .post('/vm/run-bundles', jsonBody(passedIn(LinkedRunBundleRequestSchema)), async (c) => {
      const { caller, request } = c.req.valid('json');

      return peerRuns.bundleFor(caller, request);
    })
    .get('/vm/asks', (c) => c.json({ asks: asks.open() }))
    .post('/vm/asks/:id', jsonBody(AskAnswerSchema, { limit: ASK_ANSWER_BYTES }), (c) => {
      asks.answer(c.req.param('id'), c.req.valid('json'));

      return c.json({ ok: true });
    })
    .post('/vm/asks/:id/file', async (c) => {
      await asks.keepFile(c.req.param('id'), c.req.raw.body);

      return c.json({ ok: true });
    });

const modelRoutes = ({ modelCalls, keepModels }: Pick<ForHost, 'modelCalls' | 'keepModels'>) =>
  new Hono<ApiEnv>()
    .put('/vm/models', jsonBody(GivenModelsSchema, { limit: GIVEN_BYTES }), async (c) => {
      await keepModels(c.req.valid('json'));

      return c.json({ ok: true });
    })
    .get('/vm/model-calls', (c) => c.json({ calls: modelCalls.waiting() }))
    .get('/vm/model-calls/:id', (c) =>
      c.body(modelCalls.read(c.req.param('id')), 200, { 'Content-Type': 'application/json' }),
    )
    .post('/vm/model-calls/:id', async (c) => {
      await modelCalls.answer(c.req.param('id'), c.req.raw.body);

      return c.json({ ok: true });
    });

export const createGuestRoutes = ({
  peerRuns,
  asks,
  places,
  reportFor,
  startChat,
  admitTicket,
  takeProjectFiles,
  carryOn,
  runs,
  modelCalls,
  keepModels,
  keepSubagents,
  keepCouncils,
  memory,
}: ForHost) =>
  new Hono<ApiEnv>()
    .route('/', workRoutes({ peerRuns, asks, places, reportFor }))
    .route('/', modelRoutes({ modelCalls, keepModels }))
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
    .post('/vm/unsaved', jsonBody(UnsavedAskSchema), async (c) => {
      const { folder, directories } = c.req.valid('json');

      return c.json(await unsavedWork(folder, directories));
    })
    .post('/vm/chats', jsonBody(GuestChatSchema, { limit: MAX_IMAGE_BODY_BYTES }), async (c) => {
      const { key, chat, asides = [], fromOwner, word, origin, limits, run } = c.req.valid('json');
      const { owner } = c.var.session;

      if (run) {
        const { folder: project, agent } = chat;

        return c.json(await runs.start({ chat: key, asides, project, agent, ...run }, owner), 201);
      }

      const said = word ? receivedWord(word) : fromOwner && ('owner' as const);
      const input = { ...chat, asides, ...(said ? { said } : {}) };

      return c.json(await startChat(input, owner, origin, limits, key), 201);
    })
    .post('/vm/tickets', jsonBody(GuestTicketSchema, { limit: MAX_IMAGE_BODY_BYTES }), async (c) =>
      c.json(await admitTicket(c.req.valid('json'), c.var.session.owner), 201),
    )
    .put(
      '/vm/project-files',
      jsonBody(GivenProjectFilesSchema, { limit: GIVEN_BYTES }),
      async (c) => c.json(await takeProjectFiles(c.req.valid('json'))),
    )
    .post('/vm/messages', jsonBody(GuestMessageSchema), async (c) => {
      await carryOn(c.req.valid('json'));

      return c.json({ sent: true });
    })
    .post('/vm/runs', jsonBody(GuestRunSchema, { limit: MAX_IMAGE_BODY_BYTES }), async (c) => {
      await runs.send(c.req.valid('json'));

      return c.json({ sent: true });
    });
