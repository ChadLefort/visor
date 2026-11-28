import * as z from 'zod/mini';

import { PermissionRequestSchema } from './agent-access';
import { ArtifactSummarySchema } from './artifacts';
import { saysSomething } from './chats';
import { FileMentionsSchema } from './code/file-mentions';
import { CouncilSchema } from './council';
import { HandOffInputSchema, HandOffSchema } from './hand-offs';
import { ImageAttachmentSchema, ImageAttachmentsSchema } from './images/attachments';
import { MessageMentionsSchema } from './mentions';
import { MAX_MESSAGE_LENGTH } from './messages';
import { ChosenModelsSchema, ModelPickerPreferencesSchema } from './models/model-preferences';
import { ProviderUsageSnapshotSchema } from './models/provider-usage';
import { SplitSchema } from './orchestration';
import { ShellCommandSchema } from './shell-command';
import { StageAgentProgressSchema } from './stage-agents';
import { ConversationTodosSchema } from './todos';
import {
  AgentSettingsSchema,
  AmountSchema,
  LiveToolSchema,
  MessageSchema,
  ModelOptionSchema,
  modelReference,
  PendingMessageSchema,
  SessionUsageSchema,
  ThinkingLevelSchema,
  TicketSchema,
} from './types';
import { WorkflowModeSchema } from './workflow-policy';

const WindowSchema = z.nullable(z.number().check(z.gt(0)));

/** A context window past this share warns in yellow, and past the near one in red. */
export const CONTEXT_LEVELS = { warn: 65, near: 85 } as const;

/** The model a conversation runs on and how: what changing its settings answers with. */
export const AgentChoiceSchema = z.object({
  model: ModelOptionSchema,
  thinkingLevel: ThinkingLevelSchema,
  /** Whether this conversation asked for fast mode; it applies on models that have one. */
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

export const AgentStatusSchema = z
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
    /** The models the owner left out of the pickers, so one a chat still uses can show. */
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

/** Every model with a working login here and which of them the pickers offer, for Settings. */
export const ModelVisibilitySchema = z.object({
  models: z.array(ModelOptionSchema),
  chosen: ChosenModelsSchema,
  /**
   * Where `chosen` comes from: the owner's choice in Visor, Pi's `enabledModels` until there is
   * one, or neither, which offers every model.
   */
  source: z.enum(['visor', 'pi', 'none']),
});

export type ModelVisibility = z.infer<typeof ModelVisibilitySchema>;

export const ConversationSnapshotSchema = z.object({
  /** The turn in progress: since when, and when it retries next. */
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
  /** Messages Visor handed to other linked instances, for their cards. */
  handOffs: z.optional(z.array(HandOffSchema)),
  /** Its split: the lines waiting for the owner's Start and the runs it started. */
  split: z.optional(SplitSchema),
  /** Its councils: the lineup waiting for the owner's Start and the councils it ran. */
  council: z.optional(CouncilSchema),
  agent: AgentStatusSchema,
  ticket: TicketSchema,
  messages: z.array(MessageSchema),
  /** Older messages than these exist, to load as the reader scrolls up to them. */
  earlier: z.optional(z.literal(true)),
  partial: z.string(),
  /** The thinking streaming in, while Settings shows thinking. */
  partialThinking: z.optional(z.string()),
  tools: z.array(LiveToolSchema),
  /** What the chat's agent asks the owner before it goes on, with the answers it offers. */
  permission: z.optional(PermissionRequestSchema),
  /** Owner shell commands still running, by message id, while their messages show them as started. */
  shells: z.optional(z.record(z.string(), ShellCommandSchema)),
  /** Messages sent while the agent works, until it reads them or the owner withdraws them. */
  pending: z.array(PendingMessageSchema),
  usage: SessionUsageSchema,
});

export type ConversationSnapshot = z.infer<typeof ConversationSnapshotSchema>;

const ContentSchema = z.string().check(z.maxLength(MAX_MESSAGE_LENGTH));
const RequestIdSchema = z.string().check(z.minLength(8), z.maxLength(128));

/** A message to a conversation, sent while the agent works or not. */
export const ConversationMessageSchema = z
  .object({
    content: ContentSchema,
    images: z.optional(ImageAttachmentsSchema),
    fileMentions: z.optional(FileMentionsSchema),
    /** The model a mention in the message picked, which the conversation switches to first. */
    agent: z.optional(AgentSettingsSchema),
    /** The linked instances the message mentions, which Visor hands it to as it's sent. */
    handOff: z.optional(HandOffInputSchema),
    /** Models and subagents the message names in passing, which the agent reads about. */
    mentions: z.optional(MessageMentionsSchema),
    requestId: RequestIdSchema,
  })
  .check(z.refine(saysSomething));

/** A message to one of the conversation's subagents. */
export const AgentMessageSchema = z.object({
  content: ContentSchema.check(z.refine((content) => Boolean(content.trim()))),
  requestId: RequestIdSchema,
});

export const TodoInputSchema = z.object({
  subject: z.string().check(z.maxLength(240), z.trim(), z.minLength(1)),
});

/** The stage the owner saw waiting when they approved, so a later one isn't started in its place. */
export const ApproveInputSchema = z.object({
  stage: z.optional(z.string().check(z.minLength(1), z.maxLength(100))),
});

/** What to keep in mind while compacting, if anything. */
export const CompactInputSchema = z.object({
  instructions: z.optional(z.string().check(z.maxLength(2000))),
});

export const ModeInputSchema = z.object({ mode: WorkflowModeSchema });

/** A message the agent hasn't read yet, to cancel or send now. */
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

/** Opens, switches or closes one of the browser pane's tabs. */
export const BrowserTabInputSchema = z.object({
  action: z.enum(['add', 'select', 'close']),
  tab: z.string(),
});

export type BrowserTabInput = z.infer<typeof BrowserTabInputSchema>;

/**
 * A message a popup tab's page posts to a frame of the page that opened it, from the frame's own
 * origin, for the backend to deliver with Chrome's DevTools. The pane has already checked the link
 * and the sender's origin; the backend checks the origins again.
 */
export const BrowserFrameInputSchema = z.object({
  popup: z.string(),
  opener: z.string(),
  frame: z.url({ protocol: /^https?$/ }),
  origin: z.string(),
  data: z.unknown(),
});

export type BrowserFrameInput = z.infer<typeof BrowserFrameInputSchema>;

/** An element in the pane, or the whole view; anything else picks an element. */
export const BrowserPickInputSchema = z.object({
  mode: z.catch(z.enum(['element', 'view']), 'element'),
});

/** The repository a coding item works in, until its worktree exists. */
export const RepositoryInputSchema = z.object({ path: z.string() });

export type RepositoryInput = z.infer<typeof RepositoryInputSchema>;

/** The project a chat moves into, by its folder. */
export const MoveToProjectSchema = z.object({ folder: z.string() });

export type MoveToProjectInput = z.infer<typeof MoveToProjectSchema>;

/** The owner marks one of the agent's comments resolved, or dismisses it. */
export const CommentChangeSchema = z.object({
  action: z.enum(['resolve', 'dismiss']),
  id: z.string().check(z.maxLength(64)),
});

export type CommentChange = z.infer<typeof CommentChangeSchema>;
