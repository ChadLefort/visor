import * as z from 'zod/mini';

import { PermissionRequestSchema } from '../agents/agent-access';
import { CouncilSchema } from '../agents/council';
import { StageAgentProgressSchema } from '../agents/stage-agents';
import { FileMentionsSchema } from '../code/file-mentions';
import { MessageMentionsSchema } from '../composer/mentions';
import { ImageAttachmentSchema, ImageAttachmentsSchema } from '../images/attachments';
import {
  AgentSettingsSchema,
  ModelOptionSchema,
  modelReference,
  ThinkingLevelSchema,
} from '../models/model-options';
import { ChosenModelsSchema, ModelPickerPreferencesSchema } from '../models/model-preferences';
import { ProviderUsageSnapshotSchema } from '../models/provider-usage';
import { SessionUsageSchema } from '../models/session-usage';
import { ShellCommandSchema } from '../terminal/shell-command';
import { LinkUrlSchema } from '../todos/planning-links';
import { ConversationTodosSchema } from '../todos/todos';
import { AmountSchema, WebUrlSchema } from '../wire';
import { SplitSchema } from '../workflow/orchestration';
import { WorkflowModeSchema } from '../workflow/workflow-policy';
import { ArtifactSummarySchema, ClaudeArtifactSchema } from './artifacts';
import { saysSomething } from './chats';
import { HandOffInputSchema, HandOffSchema } from './hand-offs';
import { MAX_MESSAGE_LENGTH } from './messages';
import { TicketSchema } from './ticket';
import type { Ticket } from './ticket';
import { LiveToolSchema, MessageSchema, PendingMessageSchema } from './transcript';

const WindowSchema = z.nullable(z.number().check(z.gt(0)));

export const CONTEXT_LEVELS = { warn: 65, near: 85 } as const;

export const AgentChoiceSchema = z.object({
  model: ModelOptionSchema,
  thinkingLevel: ThinkingLevelSchema,
  fast: z.boolean(),
});

export type AgentChoice = z.infer<typeof AgentChoiceSchema>;

export const ContextSnapshotSchema = z.object({
  tokens: z.nullable(AmountSchema),
  window: WindowSchema,
  estimated: z.boolean(),
  reason: z.optional(z.string()),
});

export type ContextSnapshot = z.infer<typeof ContextSnapshotSchema>;

const AgentStatusSchema = z
  .object({
    ...AgentChoiceSchema.shape,
    context: ContextSnapshotSchema,
    quota: z.object({ reason: z.string() }),
    // An instance on another usage protocol reads as having none, rather than losing the snapshot.
    providerUsage: z.optional(z.catch(z.optional(ProviderUsageSnapshotSchema), undefined)),
  })
  .check(
    z.refine(
      ({ model, providerUsage }) =>
        !providerUsage ||
        providerUsage.providerId === null ||
        providerUsage.providerId === model.provider,
    ),
  );

export type AgentStatus = z.infer<typeof AgentStatusSchema>;

export const ModelCatalogSchema = z
  .object({
    models: z.array(ModelOptionSchema),
    availability: z.optional(z.enum(['known', 'available'])),
    /**
     * Every model with a working login here as `provider/model`, before the picker's own filter, so
     * a model left out of the list isn't taken for one that can't run.
     */
    runnable: z.optional(z.array(z.string())),
    preferences: z.optional(ModelPickerPreferencesSchema),
    hidden: z.optional(z.array(ModelOptionSchema)),
    workspace: z.object({
      path: z.nullable(z.string()),
      branch: z.nullable(z.string()),
      reason: z.optional(z.string()),
    }),
  })
  .check(
    z.refine(({ models, hidden = [], preferences }) =>
      (preferences?.favorites ?? []).every((reference) =>
        [...models, ...hidden].some(
          (model) => reference === modelReference(model.provider, model.id),
        ),
      ),
    ),
  );

export type ModelCatalog = z.infer<typeof ModelCatalogSchema>;

export const ModelVisibilitySchema = z.object({
  models: z.array(ModelOptionSchema),
  chosen: ChosenModelsSchema,
  source: z.enum(['visor', 'pi', 'none']),
});

export type ModelVisibility = z.infer<typeof ModelVisibilitySchema>;

export const MAX_EARLIER_PAGES = 50;

export const EARLIER_SCROLL = { nearScreens: 2, nearPixels: 1600 } as const;

export const ConversationSnapshotSchema = z.object({
  responseActivity: z.optional(
    z.object({
      id: z.string().check(z.minLength(1)),
      since: z.optional(z.string()),
      retryAt: z.optional(z.string()),
    }),
  ),
  agents: z.optional(z.array(StageAgentProgressSchema)),
  todos: z.optional(ConversationTodosSchema),
  artifacts: z.optional(z.array(ArtifactSummarySchema)),
  claudeArtifacts: z.optional(z.array(ClaudeArtifactSchema)),
  handOffs: z.optional(z.array(HandOffSchema)),
  split: z.optional(SplitSchema),
  council: z.optional(CouncilSchema),
  agent: AgentStatusSchema,
  ticket: TicketSchema,
  messages: z.array(MessageSchema),
  earlier: z.optional(z.literal(true)),
  before: z.optional(z.string()),
  partial: z.string(),
  partialEnded: z.optional(z.literal(true)),
  partialThinking: z.optional(z.string()),
  tools: z.array(LiveToolSchema),
  permission: z.optional(PermissionRequestSchema),
  shells: z.optional(z.record(z.string(), ShellCommandSchema)),
  pending: z.array(PendingMessageSchema),
  usage: SessionUsageSchema,
});

export type ConversationSnapshot = z.infer<typeof ConversationSnapshotSchema>;

const ContentSchema = z.string().check(z.maxLength(MAX_MESSAGE_LENGTH));
const RequestIdSchema = z.string().check(z.minLength(8), z.maxLength(128));

export const ConversationMessageSchema = z
  .object({
    content: ContentSchema,
    images: z.optional(ImageAttachmentsSchema),
    fileMentions: z.optional(FileMentionsSchema),
    agent: z.optional(AgentSettingsSchema),
    handOff: z.optional(HandOffInputSchema),
    mentions: z.optional(MessageMentionsSchema),
    // oxlint-disable-next-line visor/comments -- wire protocol field for clients without mention parsing
    /**
     * Set by a client that sends the owner's typed text without working out its mentions, for the
     * server to read them from it.
     */
    readMentions: z.optional(z.literal(true)),
    requestId: RequestIdSchema,
  })
  .check(z.refine(saysSomething));

export const AgentMessageSchema = z.object({
  content: ContentSchema.check(z.refine((content) => Boolean(content.trim()))),
  requestId: RequestIdSchema,
});

export const TodoInputSchema = z.object({
  subject: z.string().check(z.maxLength(240), z.trim(), z.minLength(1)),
});

/** The stage the owner saw waiting when they approved, so a later one isn't started in its place. */
export const ApproveInputSchema = z.object({
  stage: z.string().check(z.minLength(1), z.maxLength(100)),
});

export const CompactInputSchema = z.object({
  instructions: z.optional(z.string().check(z.maxLength(2000))),
});

export const ModeInputSchema = z.object({ mode: WorkflowModeSchema });

const PendingMessageIdSchema = z.string().check(z.regex(/^\d{1,20}$/));

export const PendingMessageInputSchema = z.object({ id: PendingMessageIdSchema });

export const SendAllMessagesInputSchema = z.object({
  ids: z.array(PendingMessageIdSchema).check(z.minLength(2), z.maxLength(100)),
});

export const RestoredMessageSchema = z.object({
  content: z.string(),
  images: z.array(ImageAttachmentSchema),
});

export type RestoredMessage = z.infer<typeof RestoredMessageSchema>;

export const OpenBrowserInputSchema = z.object({
  url: z.optional(LinkUrlSchema),
});

export const BrowserTabInputSchema = z.object({
  action: z.enum(['add', 'select', 'close']),
  tab: z.string(),
});

export type BrowserTabInput = z.infer<typeof BrowserTabInputSchema>;

export const BROWSER_FRAME_BODY_BYTES = 65_536;

/**
 * A message a popup tab's page posts to a frame of the page that opened it, from the frame's own
 * origin, for the backend to deliver with Chrome's DevTools. The pane has already checked the link
 * and the sender's origin; the backend checks the origins again.
 */
export const BrowserFrameInputSchema = z.object({
  popup: z.string(),
  opener: z.string(),
  frame: WebUrlSchema,
  origin: z.string(),
  data: z.unknown(),
});

export type BrowserFrameInput = z.infer<typeof BrowserFrameInputSchema>;

export const BrowserPickInputSchema = z.object({
  mode: z.catch(z.enum(['element', 'view']), 'element'),
  tab: z.optional(z.string()),
});

export const RepositoryInputSchema = z.object({ path: z.string() });

export type RepositoryInput = z.infer<typeof RepositoryInputSchema>;

export const MoveToProjectSchema = z.object({ folder: z.string() });

export type MoveToProjectInput = z.infer<typeof MoveToProjectSchema>;

export const CommentChangeSchema = z.object({
  action: z.enum(['resolve', 'dismiss']),
  id: z.string().check(z.maxLength(64)),
});

export type CommentChange = z.infer<typeof CommentChangeSchema>;

export const MAX_RESOLVED_COMMENTS = 100;

type CommentFields = Pick<Ticket, 'agentComments' | 'resolvedComments' | 'commentReplies'>;

export const changedComments = (
  { agentComments, resolvedComments, commentReplies }: CommentFields,
  { action, id }: CommentChange,
  at: string,
): CommentFields => {
  if (action === 'dismiss') {
    return {
      ...(agentComments && { agentComments: agentComments.filter((comment) => comment.id !== id) }),
      ...(resolvedComments && {
        resolvedComments: resolvedComments.filter((entry) => entry.id !== id),
      }),
      ...(commentReplies && { commentReplies: commentReplies.filter((reply) => reply.to !== id) }),
    };
  }

  if (resolvedComments?.some((entry) => entry.id === id)) return {};

  return {
    resolvedComments: [...(resolvedComments ?? []), { id, at }].slice(-MAX_RESOLVED_COMMENTS),
  };
};
