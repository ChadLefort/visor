import type { ConversationId } from '@earendil-works/pi-durable';
import { PermissionAnswerSchema } from '@visor/shared/agents/agent-turn';
import { ARTIFACT_ID } from '@visor/shared/chats/artifacts';
import {
  AgentMessageSchema,
  ApproveInputSchema,
  CompactInputSchema,
  ConversationMessageSchema,
  MAX_EARLIER_PAGES,
  ModeInputSchema,
  PendingMessageInputSchema,
  SendAllMessagesInputSchema,
  TodoInputSchema,
} from '@visor/shared/chats/conversation';
import { HandOffRetrySchema } from '@visor/shared/chats/hand-offs';
import { agentToken, mentionInstances, sentWith } from '@visor/shared/composer/mentions';
import type { MentionAgentDefinition } from '@visor/shared/composer/mentions';
import { agentMentionNote } from '@visor/shared/composer/send-notes';
import { DismissRepliesSchema } from '@visor/shared/composer/suggested-replies';
import { DiffScopeSchema } from '@visor/shared/git/diff-scopes';
import type { DiffScope } from '@visor/shared/git/diff-scopes';
import {
  IMAGE_REFS_HEADER,
  MAX_IMAGE_BODY_BYTES,
  wantsImageRefs,
} from '@visor/shared/images/attachments';
import { RequestError } from '@visor/shared/responses';
import { ShellCommandInputSchema } from '@visor/shared/terminal/shell-command';
import { Hono } from 'hono';
import * as z from 'zod';

import {
  jsonBody,
  paramOf,
  parsedBody,
  queryOf,
  stillSignedIn,
} from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { withFileContext } from '~/server/code/message-context';
import { TICKET } from '~/server/conversations/paths';
import { createCouncilRoutes } from '~/server/council/route';
import { parseAgentSettings } from '~/server/models/agent';
import { parseFavoriteInput } from '~/server/models/settings/model-preferences';
import { createSplitRoutes } from '~/server/orchestration/route';
import type { Application } from '~/server/runtime/application.ts';
import { parseCommentChange } from '~/server/workflow/code-comments';
import { typedMentions } from '~/server/workflow/message-mentions';

type Conversations = Pick<
  Application,
  'conversations' | 'models' | 'handOffs' | 'remoteChats' | 'code' | 'link' | 'split' | 'council'
>;

type TicketEvents = (request: Request, key: string, conversationId: ConversationId) => Response;

const ARTIFACT = `${TICKET}/artifacts/:name` as const;
const AGENT = `${TICKET}/agents/:id` as const;
const AGENT_IMAGE = `${AGENT}/images/:entryId/:index` as const;
const IMAGE = `${TICKET}/images/:entryId/:index` as const;

const artifact = paramOf(z.object({ key: z.string(), name: z.string().regex(ARTIFACT_ID) }));

const agent = paramOf(z.object({ key: z.string(), id: z.string().regex(/^\d{1,20}$/) }));

const imageParam = paramOf(
  z.object({
    key: z.string(),
    entryId: z.string().regex(/^\d{1,15}$/),
    index: z.string().regex(/^\d{1,6}$/),
  }),
);

const agentImageParam = paramOf(
  z.object({
    key: z.string(),
    id: z.string().regex(/^\d{1,20}$/),
    entryId: z.string().regex(/^\d{1,15}$/),
    index: z.string().regex(/^\d{1,6}$/),
  }),
);

const ok = { ok: true } as const;

const AGENT_MESSAGE_ERROR = 'Provide content and a unique requestId.';

const STEER_IMAGES_ERROR = 'A subagent takes text alone. Send the images without its mention.';

const earlierError = { error: `Ask for 1 to ${MAX_EARLIER_PAGES} pages of earlier messages.` };

// oxlint-disable-next-line visor/comments -- an iPhone app older than the server asks by page number
const EarlierQuerySchema = z.object({
  before: z
    .string()
    .regex(/^[1-9]\d{0,14}$/)
    .optional(),
  pages: z.coerce
    .number(earlierError)
    .int(earlierError)
    .min(1, earlierError)
    .max(MAX_EARLIER_PAGES, earlierError)
    .default(1),
});

const DiffQuerySchema = z.object({
  scope: z._default(
    // The shared schema checks it; this names its type, which that schema's pattern can't.
    z.custom<DiffScope>((value) => DiffScopeSchema.safeParse(value).success, {
      error: 'Choose a diff scope of working, branch, base or commit:<id>.',
    }),
    'working',
  ),
});

const taskBody = <S extends z.core.$ZodType<object>>(schema: S, message: string) =>
  jsonBody(schema, { message, limit: MAX_IMAGE_BODY_BYTES });

const createReadRoutes = (app: Conversations, events: TicketEvents) =>
  new Hono<ApiEnv>()
    .get(TICKET, async (c) => {
      c.header('Vary', IMAGE_REFS_HEADER);

      return c.json(
        await app.conversations.snapshot(
          c.req.param('key'),
          wantsImageRefs(c.req.raw.headers) ? { imageRefs: true } : undefined,
        ),
      );
    })
    .get(`${TICKET}/agent-definitions`, async (c) =>
      c.json(await app.models.agentDefinitions(c.req.param('key'))),
    )
    .get(`${TICKET}/models`, async (c) =>
      c.json(await app.models.modelsForTicket(c.req.param('key'))),
    )
    // Asks each instance how they're getting on, for the @ menu to offer carrying one on.
    .get(`${TICKET}/remote-chats`, async (c) =>
      c.json(await app.remoteChats.list(c.req.param('key'))),
    )
    .get(`${TICKET}/cache-misses`, async (c) =>
      c.json(await app.conversations.cacheMisses(c.req.param('key'))),
    )
    .get(`${TICKET}/context-burden`, async (c) =>
      c.json(await app.conversations.contextBurden(c.req.param('key'))),
    )
    .get(`${TICKET}/earlier`, queryOf(EarlierQuerySchema), async (c) => {
      const { before, pages } = c.req.valid('query');

      c.header('Vary', IMAGE_REFS_HEADER);

      return c.json(
        await app.conversations.earlier(
          c.req.param('key'),
          before ? { before: Number(before) } : { pages },
          wantsImageRefs(c.req.raw.headers) ? { imageRefs: true } : undefined,
        ),
      );
    })
    .get(IMAGE, imageParam, async (c) => {
      const { key, entryId, index } = c.req.valid('param');

      return (
        (await app.conversations.image(key, Number(entryId), Number(index))) ??
        c.json({ error: 'Image not found.' }, 404)
      );
    })
    .get(ARTIFACT, artifact, async (c) => {
      const version = Number(c.req.query('version') ?? '') || undefined;

      return (
        (await app.conversations.artifact(
          c.req.valid('param').key,
          c.req.valid('param').name,
          version,
        )) ?? c.json({ error: 'Artifact not found.' }, 404)
      );
    })
    .get(AGENT, agent, async (c) => {
      c.header('Vary', IMAGE_REFS_HEADER);

      return c.json(
        await app.conversations.agentTranscript(
          c.req.valid('param').key,
          c.req.valid('param').id,
          wantsImageRefs(c.req.raw.headers) ? { imageRefs: true } : undefined,
        ),
      );
    })
    .get(AGENT_IMAGE, agentImageParam, async (c) => {
      const { key, id, entryId, index } = c.req.valid('param');

      return (
        (await app.conversations.agentImage(key, id, Number(entryId), Number(index))) ??
        c.json({ error: 'Image not found.' }, 404)
      );
    })
    .get(`${TICKET}/diff`, queryOf(DiffQuerySchema), async (c) =>
      c.json(await app.conversations.diffForTicket(c.req.param('key'), c.req.valid('query').scope)),
    )
    // Resolving the conversation is enough to answer 404 before the stream starts. Its page opening
    // brings its worktree's services back, if Visor started again without them.
    .get(`${TICKET}/events`, async (c) => {
      const key = c.req.param('key');
      const stream = events(c.req.raw, key, await app.conversations.conversationId(key));

      void app.conversations.warmServices(key).catch(() => undefined);

      return stream;
    });

type Sent = z.infer<typeof ConversationMessageSchema>;

// oxlint-disable-next-line visor/comments -- contract with clients that leave mentions to the server
// A message from a client that leaves its mentions to the server takes the fields the web works out
// before it sends, beside the ones it sent. One that leads with a running subagent goes to that
// subagent alone, with any quote above it, and then there's nothing left to send here.
const readTyped = async (
  app: Conversations,
  key: string,
  sent: Sent,
  definitions: readonly MentionAgentDefinition[],
): Promise<Sent | undefined> => {
  if (!sent.readMentions || !sent.content.includes('@')) return sent;

  const { quote, text, intent, agent } = await typedMentions(app, key, sent, definitions);

  if (!intent.steer) return { ...sentWith(intent, agent), ...sent };

  if (sent.images?.length) throw new RequestError('invalid-request', STEER_IMAGES_ERROR);

  const steer = AgentMessageSchema.safeParse({
    content: text.slice(agentToken(intent.steer).length).trim(),
    requestId: sent.requestId,
  });

  if (!steer.success) throw new RequestError('invalid-request', AGENT_MESSAGE_ERROR);

  await app.conversations.steerAgent(
    key,
    intent.steer.id,
    `${quote}${steer.data.content}`,
    sent.requestId,
  );

  return undefined;
};

// The instances a message mentions get it once it's checked, so the note on what they started goes
// in with it; a retry under the same request keeps the ones that started. A model it leads with
// answers it, switched through the picker's own path, and a model this instance can't use stops it.
// Sent while the agent works, it goes in at the next tool boundary.
const sendMessage = async (app: Conversations, key: string, received: Sent) => {
  const definitions = received.content.includes('@') ? await app.models.agentDefinitions(key) : [];

  const sent = await readTyped(app, key, received, definitions);

  if (!sent) return;

  const content = await withFileContext(
    { snapshot: app.conversations.snapshot, code: app.code },
    key,
    sent.content,
    sent.fileMentions,
  );

  if (sent.agent) await app.models.updateSettings(key, sent.agent);

  await app.models.checkConversationModel(key);

  const handOffs = sent.handOff
    ? await app.handOffs.handOff(key, sent.requestId, sent.handOff)
    : [];

  const note = agentMentionNote(
    sent.content,
    definitions,
    {
      handOffs,
      ...(sent.agent ? { switched: sent.agent } : {}),
      ...sent.mentions,
    },
    {
      instances: mentionInstances(app.link.view()),
      files: sent.fileMentions?.map(({ path }) => path),
    },
  );

  const workflow = await app.conversations.workflowMention(key, sent.content);
  const council = sent.handOff ? {} : await app.council.mention(key, sent.content);

  await app.conversations.message(key, content, 'steer', sent.requestId, sent.images ?? [], {
    ...note,
    ...council,
    ...(workflow.workflow ? { workflow: workflow.workflow } : {}),
    ...(workflow.asides ? { asides: [...(note.asides ?? []), ...workflow.asides] } : {}),
  });
};

const createMessageRoutes = (app: Conversations) =>
  new Hono<ApiEnv>()
    .post(
      `${TICKET}/shell`,
      jsonBody(ShellCommandInputSchema, { limit: 100_000 }),
      stillSignedIn('Sign in to run a command.'),
      async (c) => {
        await app.conversations.runShell(c.req.param('key'), c.req.valid('json'));

        return c.json(ok, 202);
      },
    )
    .post(
      `${TICKET}/shell/stop`,
      jsonBody(z.strictObject({ requestId: ShellCommandInputSchema.shape.requestId })),
      stillSignedIn('Sign in to stop a command.'),
      async (c) => {
        await app.conversations.stopShell(c.req.param('key'), c.req.valid('json').requestId);

        return c.json(ok, 202);
      },
    )
    .post(
      `${AGENT}/messages`,
      agent,
      taskBody(AgentMessageSchema, AGENT_MESSAGE_ERROR),
      async (c) => {
        const { content, requestId } = c.req.valid('json');

        const { key, id } = c.req.valid('param');

        await app.conversations.steerAgent(key, id, content, requestId);

        return c.json(ok, 202);
      },
    )
    .post(
      `${TICKET}/messages`,
      taskBody(ConversationMessageSchema, 'Provide content or images and a unique requestId.'),
      async (c) => {
        await sendMessage(app, c.req.param('key'), c.req.valid('json'));

        return c.json(ok, 202);
      },
    )
    .post(
      `${TICKET}/compact`,
      jsonBody(CompactInputSchema, { message: 'Keep compaction instructions to 2000 characters.' }),
      async (c) => {
        await app.conversations.compact(
          c.req.param('key'),
          c.req.valid('json').instructions?.trim() || undefined,
        );

        return c.json(ok, 202);
      },
    )
    .route('/', createPendingMessageRoutes(app));

const createPendingMessageRoutes = (app: Conversations) =>
  new Hono<ApiEnv>()
    .post(
      `${TICKET}/withdraw`,
      jsonBody(PendingMessageInputSchema, { message: 'Provide the message to withdraw.' }),
      async (c) => {
        return c.json(await app.conversations.withdraw(c.req.param('key'), c.req.valid('json').id));
      },
    )
    .post(
      `${TICKET}/send-now`,
      jsonBody(PendingMessageInputSchema, { message: 'Provide the message to send now.' }),
      async (c) => {
        await app.conversations.sendNow(c.req.param('key'), c.req.valid('json').id);

        return c.json(ok);
      },
    )
    .post(
      `${TICKET}/send-all-now`,
      jsonBody(SendAllMessagesInputSchema, {
        message: 'Choose the pending messages to send together.',
      }),
      async (c) => {
        await app.conversations.sendAllNow(c.req.param('key'), c.req.valid('json').ids);

        return c.json(ok);
      },
    );

const createWorkflowRoutes = (app: Conversations) =>
  new Hono<ApiEnv>()
    .post(`${ARTIFACT}/delete`, artifact, async (c) =>
      (await app.conversations.deleteArtifact(c.req.valid('param').key, c.req.valid('param').name))
        ? c.json(ok)
        : c.json({ error: 'Artifact not found.' }, 404),
    )
    .post(`${TICKET}/model-favorites`, parsedBody(parseFavoriteInput), async (c) =>
      c.json(await app.models.setModelFavorite(c.req.param('key'), c.req.valid('json'))),
    )
    .post(`${TICKET}/settings`, parsedBody(parseAgentSettings), async (c) =>
      c.json(await app.models.updateSettings(c.req.param('key'), c.req.valid('json'))),
    )
    .post(
      `${TICKET}/hand-offs/retry`,
      jsonBody(HandOffRetrySchema, { message: 'Choose the hand-off to try again.' }),
      async (c) => c.json(await app.handOffs.retry(c.req.param('key'), c.req.valid('json'))),
    )
    .post(
      `${TICKET}/todos`,
      jsonBody(TodoInputSchema, { message: 'Provide a todo of up to 240 characters.' }),
      async (c) => {
        await app.conversations.addTodo(c.req.param('key'), c.req.valid('json').subject);

        return c.json(ok);
      },
    )
    .post(`${TICKET}/approve`, jsonBody(ApproveInputSchema), async (c) => {
      await app.conversations.approve(c.req.param('key'), c.req.valid('json').stage);

      return c.json(ok);
    })
    .post(`${TICKET}/stop`, async (c) => {
      await app.conversations.stop(c.req.param('key'));

      return c.json(ok);
    })
    .post(`${TICKET}/code-comment`, parsedBody(parseCommentChange), async (c) =>
      c.json(await app.conversations.codeComment(c.req.param('key'), c.req.valid('json'))),
    )
    .post(
      `${TICKET}/replies/dismiss`,
      jsonBody(DismissRepliesSchema, { message: 'Send the suggested replies you are dismissing.' }),
      async (c) =>
        c.json(
          await app.conversations.dismissReplies(c.req.param('key'), c.req.valid('json').offer),
        ),
    )
    .post(
      `${TICKET}/permission`,
      jsonBody(PermissionAnswerSchema, { message: 'Answer the question that is waiting.' }),
      async (c) =>
        c.json({
          answered: await app.conversations.answerPermission(
            c.req.param('key'),
            c.req.valid('json'),
          ),
        }),
    )
    .post(
      `${TICKET}/mode`,
      jsonBody(ModeInputSchema, { message: 'Choose manual or auto.' }),
      async (c) => {
        await app.conversations.setMode(c.req.param('key'), c.req.valid('json').mode);

        return c.json(ok);
      },
    );

export const createTicketRoutes = (app: Conversations, events: TicketEvents) =>
  new Hono<ApiEnv>()
    .route('/', createReadRoutes(app, events))
    .route('/', createMessageRoutes(app))
    .route('/', createWorkflowRoutes(app))
    .route('/', createSplitRoutes(app))
    .route('/', createCouncilRoutes(app));
