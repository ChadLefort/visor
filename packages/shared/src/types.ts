import * as z from 'zod/mini';

import { BrowserPartitionSchema } from './browser-partition';
import { ImageAttachmentsSchema } from './images/attachments';
import { ServiceIdSchema } from './managed-services';
import { ProjectColorSchema, ProjectIconSchema } from './projects';
import { ShellCommandSchema } from './shell-command';
import { isDateString } from './wire';
import { fallbackStageName, StageIdSchema } from './workflow-config';
import { WorkflowModeSchema } from './workflow-policy';

/** A workflow stage, by its id. */
export const StageSchema = StageIdSchema;

export type Stage = z.infer<typeof StageSchema>;

/** A stage as a client shows it, without having to know the workflow. */
export const TicketStageSchema = z.object({ id: StageSchema, name: z.string() });

export type TicketStage = z.infer<typeof TicketStageSchema>;

/** What to call one of a ticket's stages, or one an old result names that its stages no longer list. */
export const stageNameOf = (ticket: { stages: readonly TicketStage[] }, id: string) =>
  ticket.stages.find((stage) => stage.id === id)?.name ?? fallbackStageName(id);

export const TicketStatusSchema = z.enum([
  'running',
  'waiting',
  'approval',
  'blocked',
  'stopped',
  'completed',
]);

export type TicketStatus = z.infer<typeof TicketStatusSchema>;

export const PullRequestSchema = z.object({ number: z.number(), url: z.string() });

export type PullRequest = z.infer<typeof PullRequestSchema>;

export const StageResultSchema = z.object({
  stage: StageSchema,
  /** `returned`: the work went back to an earlier stage to run it again. */
  outcome: z.enum(['completed', 'blocked', 'skipped', 'returned']),
  summary: z.string(),
  blockers: z.optional(z.array(z.string())),
  recordedAt: z.string(),
  /** For `returned`: the stage the work went back to. */
  returnedTo: z.optional(StageSchema),
  /** For a return that starts the next part: the part just finished. */
  part: z.optional(
    z.object({ branch: z.optional(z.string()), pullRequest: z.optional(PullRequestSchema) }),
  ),
});

export const TicketServiceSchema = z.object({
  service: z.string(),
  kind: z.optional(z.enum(['api', 'client'])),
  origin: z.string(),
  /** Host mode's plain `localhost` address beside a proxy name, for what only localhost may load. */
  local: z.optional(z.string()),
});

export type TicketService = z.infer<typeof TicketServiceSchema>;

export const PhoneInputSchema = z.strictObject({ service: ServiceIdSchema });

const TicketPhoneSchema = z.object({
  service: ServiceIdSchema,
  urls: z.array(z.url({ protocol: /^https?$/ })).check(z.minLength(1)),
});

/** What starts a chat when the owner doesn't, from the app. */
export const CHAT_ORIGINS = ['cron', 'discord', 'voice', 'heartbeat', 'agent', 'memory'] as const;

export type ChatOrigin = (typeof CHAT_ORIGINS)[number];

export const ResolvedCommentSchema = z.object({
  id: z.string(),
  reason: z.optional(z.string()),
  at: z.string(),
});

export type ResolvedComment = z.infer<typeof ResolvedCommentSchema>;

export const AgentCommentSchema = z.object({
  id: z.string(),
  /** Relative to the conversation's folder, as Code lists it. */
  path: z.string(),
  line: z.number(),
  endLine: z.number(),
  text: z.string(),
  at: z.string(),
});

export type AgentComment = z.infer<typeof AgentCommentSchema>;

export const CommentReplySchema = z.object({
  id: z.string(),
  to: z.string(),
  text: z.string(),
  at: z.string(),
});

const BrowserTabSchema = z.object({
  id: z.string(),
  url: z.string(),
  title: z.string(),
  favicon: z.optional(z.string()),
});

export const WorkspaceRuntimeSchema = z.enum(['host', 'container']);

export type WorkspaceRuntime = z.infer<typeof WorkspaceRuntimeSchema>;

export const WorkspaceRuntimeInputSchema = z.strictObject({
  workspaceRuntime: z.optional(WorkspaceRuntimeSchema),
});

const ItemLinkSchema = z.object({
  kind: z.enum(['url', 'container']),
  target: z.string(),
  title: z.optional(z.string()),
});

const LinkedPeerSchema = z.object({ url: z.string(), name: z.string() });

export const LinkedFromSchema = z.object({
  instance: LinkedPeerSchema,
  chat: z.object({ key: z.string(), summary: z.string(), path: z.string() }),
});

export type LinkedFrom = z.infer<typeof LinkedFromSchema>;

/** What a chat on another instance waits on the owner for there. */
export const LinkedWaitingSchema = z.enum(['question', 'approval', 'blocked', 'failure']);

export type LinkedWaiting = z.infer<typeof LinkedWaitingSchema>;

/**
 * Where a run stands: `working`, `waiting` on the owner, `handed-back` once its work is back with
 * the conversation that started it, `stopped` by the owner, `failed`, or `moved` to another
 * instance, where a new run carries its work on.
 */
export const RUN_STATES = [
  'working',
  'waiting',
  'handed-back',
  'stopped',
  'failed',
  'moved',
] as const;

export type RunState = (typeof RUN_STATES)[number];

/**
 * The linked instance a run works on, when it isn't this one, and its key there once it started,
 * which opens it on that instance.
 */
export const RunPeerSchema = z.object({
  url: z.string(),
  name: z.string(),
  key: z.optional(z.string()),
  /** The run's page on that instance, which differs for a chat and a ticket. */
  path: z.optional(z.string()),
});

/** A run as lists show it, by the instance it works on. */
export const RunRowSchema = z.object({
  key: z.string(),
  title: z.string(),
  state: z.enum(RUN_STATES),
  waiting: z.optional(LinkedWaitingSchema),
  instance: z.optional(RunPeerSchema),
  /** The provider of the model it runs on, for its mark; older instances leave it out. */
  provider: z.optional(z.string().check(z.maxLength(100))),
});

export const RemoteWaitingSchema = z.object({
  instance: LinkedPeerSchema,
  chat: z.object({ key: z.string(), summary: z.string() }),
  kind: LinkedWaitingSchema,
});

export type RemoteWaiting = z.infer<typeof RemoteWaitingSchema>;

const WAITING_WORDS: Record<LinkedWaiting, string> = {
  question: 'asks a question',
  approval: 'needs your approval',
  blocked: 'is blocked',
  failure: 'hit an error',
};

/** Who's waiting on the owner for a chat this one started there, like "GLaDOS asks a question". */
export const remoteWaitingLabel = ({ instance, kind }: RemoteWaiting) =>
  `${instance.name} ${WAITING_WORDS[kind]}`;

export const TicketSchema = z.object({
  key: z.string(),
  source: z.enum(['jira', 'local']),
  /** A chat is a free conversation without stages; the others walk the stage workflow. */
  kind: z.enum(['coding', 'general', 'chat']),
  summary: z.string(),
  description: z.string(),
  conversationId: z.string(),
  mode: WorkflowModeSchema,
  status: TicketStatusSchema,
  stage: StageSchema,
  /** The workflow its stages come from, by id; unset is the default. */
  workflow: z.optional(z.string()),
  /**
   * The stages its work runs through, in order, with their names: the plan once its first stage
   * made one, before that the workflow's. None for a chat.
   */
  stages: z.array(TicketStageSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
  results: z.array(StageResultSchema),
  /** The latest finished response, derived from Pi Durable, not the workflow status. */
  completion: z.optional(z.object({ id: z.string(), at: z.string() })),
  /** Why the latest response failed, such as a provider error; gone once a response succeeds. */
  failure: z.optional(z.object({ message: z.string(), at: z.string() })),
  /** Presentation only: the owner has not viewed this finished response yet. */
  unseenCompletion: z.optional(z.literal(true)),
  /** What the agent ended its turn asking the owner, until they answer; viewing doesn't clear it. */
  question: z.optional(z.string()),
  /** Presentation only: left out of Now until this time or a new blocker/approval. */
  snoozedUntil: z.optional(z.string().check(z.refine(isDateString))),
  /** Presentation only: put away until the owner or something that needs them brings it back. */
  archivedAt: z.optional(z.string().check(z.refine(isDateString))),
  blocker: z.optional(z.string()),
  /** The repository the item works in; its worktree is created from it. */
  repository: z.optional(z.string()),
  workspace: z.optional(z.string()),
  workspaceRuntime: z.optional(WorkspaceRuntimeSchema),
  branch: z.optional(z.string()),
  services: z.optional(z.array(TicketServiceSchema)),
  phone: z.optional(z.array(TicketPhoneSchema)),
  container: z.optional(z.object({ project: z.string() })),
  links: z.optional(z.array(ItemLinkSchema).check(z.maxLength(12))),
  /** The pull request the work is on now: the one Publish pushes to and the next stacked part builds on. */
  pullRequest: z.optional(PullRequestSchema),
  /**
   * Every pull request the conversation is about, in order: earlier stacked parts, others linked in
   * any repository, then the current one. Left out when there are none.
   */
  pullRequests: z.optional(z.array(PullRequestSchema)),
  /** Set while a fix the heartbeat handed over waits for the owner: pushes stay blocked until they reply. */
  pushHold: z.optional(z.object({ pull: z.string(), since: z.string() })),
  /**
   * A chat's primary Jira ticket: the one it started from or was first linked to, which its branch,
   * worktree and checks follow.
   */
  linkedTicket: z.optional(z.object({ key: z.string(), summary: z.optional(z.string()) })),
  /** The chat's other Jira tickets, like a ticket's sub tasks. Older instances see only the primary. */
  linkedTickets: z.optional(
    z.array(z.object({ key: z.string(), summary: z.optional(z.string()) })),
  ),
  /** Where a chat edits: the folder it started in, or its own worktree. */
  workspaceMode: z.optional(z.enum(['folder', 'worktree'])),
  /** A chat working in a folder the owner chose that isn't a git repository, so it has no worktrees. */
  plainFolder: z.optional(z.literal(true)),
  /** The desktop app's browser pane: its open tab's address, and every tab when it has several. */
  browser: z.optional(
    z.object({
      id: z.string(),
      url: z.string(),
      tabs: z.optional(z.array(BrowserTabSchema)),
      active: z.optional(z.string()),
      /** The pane's profile, set only for a pane on another computer, which made its name. */
      partition: z.optional(BrowserPartitionSchema),
      /** The computer the pane is on, when it isn't this one. */
      host: z.optional(z.object({ name: z.string() })),
      /** When the chat's agent last drove a pane on another computer, by this instance's clock. */
      driven: z.optional(z.number()),
    }),
  ),
  /** Code comments the agent, or the owner for one of the agent's, marked as dealt with. */
  resolvedComments: z.optional(z.array(ResolvedCommentSchema)),
  agentComments: z.optional(z.array(AgentCommentSchema)),
  /** What the agent said in a comment's thread without resolving it. */
  commentReplies: z.optional(z.array(CommentReplySchema)),
  /** Left out for a chat the owner started in the app. */
  origin: z.optional(z.enum(CHAT_ORIGINS)),
  /** The model provider the conversation is using, for its icon in lists. */
  provider: z.optional(z.string()),
  /** A chat another linked instance's conversation started here, which answers to it. */
  linkedFrom: z.optional(LinkedFromSchema),
  /** A chat this one started on another linked instance that's waiting on the owner there. */
  remoteWaiting: z.optional(RemoteWaitingSchema),
  /** Its plan goes through its workflow's split lane: it started runs, or is about to. */
  lane: z.optional(z.literal('split')),
  /** Runs it proposed wait for the owner's Start, which its `question` says. */
  splitProposed: z.optional(z.literal(true)),
  /** The conversation that started it as one of the runs of its split. */
  runOf: z.optional(
    z.object({
      key: z.string(),
      summary: z.string(),
      /** What its branch's name starts with, when that isn't the key; older instances leave it out. */
      stem: z.optional(z.string()),
      /**
       * The linked instance the conversation that started it is on, when it isn't this one, with
       * that conversation's page there.
       */
      instance: z.optional(z.extend(LinkedPeerSchema, { path: z.optional(z.string()) })),
      /** Where it stands as a run, kept in step with the conversation that started it. */
      state: z.optional(z.enum(RUN_STATES)),
    }),
  ),
  /** Its runs on other linked instances, which no list here has as tickets of their own. */
  runs: z.optional(z.array(RunRowSchema)),
  /** Its runs that wait on the owner, which it stands in for wherever work that needs them shows. */
  runsWaiting: z.optional(
    z.array(
      z.object({
        key: z.string(),
        summary: z.string(),
        kind: LinkedWaitingSchema,
        /** When it started this wait, so each new one notifies once. */
        since: z.optional(z.string()),
        /** The linked instance it works on, when it isn't this one. */
        instance: z.optional(RunPeerSchema),
      }),
    ),
  ),
  /**
   * Its latest answer replies to something the owner said on the surface the chat talks to, like
   * Discord, and went out there or is on its way. Left out once a reply can't be delivered.
   */
  repliedThere: z.optional(z.literal(true)),
});

export type Ticket = z.infer<typeof TicketSchema>;

/**
 * Where the owner holds conversations with Visor away from the app: a Home Assistant speaker and
 * the Discord bot. A reply to what they said there reaches them there.
 */
export const CONVERSATION_SURFACES = ['voice', 'discord'] as const satisfies readonly ChatOrigin[];

/**
 * A ticket as the server's own features check it: everything but its stages' names, which come
 * from the workflow. What goes to a client is a whole `Ticket`.
 */
export type TicketState = Omit<Ticket, 'stages'>;

/** `all` runs the workflow's stages; `first` only the stage work starts in; `none` has no stages. */
export const TICKET_KINDS = {
  coding: { stages: 'all', repository: 'required', route: '/development/$key', label: 'Coding' },
  general: { stages: 'first', repository: 'none', route: '/development/$key', label: 'General' },
  chat: { stages: 'none', repository: 'optional', route: '/chat/$key', label: 'Chat' },
} as const satisfies Record<
  Ticket['kind'],
  {
    stages: 'all' | 'first' | 'none';
    repository: 'required' | 'optional' | 'none';
    route: string;
    label: string;
  }
>;

type Kind = Pick<Ticket, 'kind'>;

type Status = { status: TicketStatus };

export const isChatKind = (kind: Ticket['kind'] | undefined): kind is 'chat' => kind === 'chat';

export const isChat = (item: Partial<Kind>) => isChatKind(item.kind);

/**
 * A chat outside every project and repository: the bot's side of Visor, where Discord, voice and
 * crons without a project talk. The persona, the bot's memory and the home belong here and nowhere
 * else.
 */
export const isGeneralChat = (
  item: Pick<Ticket, 'kind' | 'repository' | 'workspace'> & { sourceRepo?: string },
) => isChat(item) && !item.sourceRepo && !item.repository && !item.workspace;

/**
 * Whether the latest answer replied to the owner's own message in a conversation they're having on
 * another surface, and reached them there, so the app has nothing new for them. What Visor says
 * on its own, like a cron's report that also goes to Discord, isn't, and neither is a chat turned
 * into staged work, whose stages wait on the owner in the app. Linked items name only chats.
 */
export const repliedWhereAsked = (
  item: Partial<Pick<Ticket, 'kind' | 'origin' | 'repliedThere'>>,
) =>
  isChat(item) &&
  item.repliedThere === true &&
  CONVERSATION_SURFACES.some((surface) => surface === item.origin);

export const hasStages = (item: Kind) => TICKET_KINDS[item.kind].stages !== 'none';

/** Whether its first stage plans the stages after it. */
export const hasPlanningStep = (item: Kind) => TICKET_KINDS[item.kind].stages === 'all';

export const supportsRepository = (item: Kind) => TICKET_KINDS[item.kind].repository !== 'none';

export const requiresRepository = (item: Kind) => TICKET_KINDS[item.kind].repository === 'required';

// Coding tickets have code tools even before setup; chats need an attached repository.
export const hasRepository = (item: Kind & Pick<Ticket, 'repository'>) =>
  requiresRepository(item) || (isChat(item) && Boolean(item.repository));

export const needsOwnerDecision = (item: Status) =>
  item.status === 'approval' || item.status === 'blocked';

type OwnerWait = Status &
  Partial<
    Pick<
      Ticket,
      | 'kind'
      | 'unseenCompletion'
      | 'question'
      | 'linkedFrom'
      | 'remoteWaiting'
      | 'runOf'
      | 'runsWaiting'
      | 'origin'
      | 'repliedThere'
    >
  >;

/**
 * Whether a conversation waits on the owner, including a chat another instance asked for, so
 * nothing archives it meanwhile. Linked wire items omit the kind for staged work.
 */
export const waitsOnOwner = (item: OwnerWait) =>
  Boolean(item.remoteWaiting) ||
  Boolean(item.runsWaiting?.length) ||
  item.unseenCompletion === true ||
  Boolean(item.question) ||
  needsOwnerDecision(item) ||
  (!isChat(item) && item.status === 'waiting');

/**
 * Whether it shows in Needs you. A chat another instance asked for answers to the chat that
 * asked, which is the one that needs the owner, with who's waiting, and a run answers to the
 * conversation that started it the same way. A reply that reached the owner where they asked stays
 * in the chat list instead, unless a chat or run it started waits.
 */
export const needsOwner = (item: OwnerWait) =>
  !item.linkedFrom &&
  !item.runOf &&
  (Boolean(item.remoteWaiting) || Boolean(item.runsWaiting?.length) || !repliedWhereAsked(item)) &&
  waitsOnOwner(item);

export const isIdleChat = (item: Kind & Status) => isChat(item) && item.status === 'waiting';

export const hasFinishedResponse = (item: Kind & Status) =>
  item.status === 'completed' || isIdleChat(item);

export const hasAnswered = (item: Status) =>
  item.status === 'waiting' || item.status === 'completed';

export const isSettledChat = (item: Status) => hasAnswered(item) || item.status === 'stopped';

export const acceptsFeedback = (item: Status) =>
  !needsOwnerDecision(item) && item.status !== 'stopped';

export const canReportStage = (item: Status) =>
  item.status === 'running' || item.status === 'waiting' || item.status === 'blocked';

export const canReturnStage = (item: Status) => item.status !== 'stopped';

export const isActiveTicket = (item: Status) =>
  item.status !== 'completed' && item.status !== 'stopped';

/** Display context stored beside workflow input, independent of the model's instructions. */
export const WorkflowContextSchema = z.object({
  stage: StageSchema,
  ticket: z.optional(z.object({ key: z.string(), summary: z.string(), description: z.string() })),
});

export type WorkflowContext = z.infer<typeof WorkflowContextSchema>;

export const LiveToolSchema = z.object({
  id: z.string(),
  name: z.string(),
  arguments: z.string(),
  output: z.string(),
});

export type LiveTool = z.infer<typeof LiveToolSchema>;

export const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;

export const ThinkingLevelSchema = z.enum(THINKING_LEVELS);

export type ThinkingLevel = z.infer<typeof ThinkingLevelSchema>;

export const AmountSchema = z.number().check(z.gte(0));

export const ModelOptionSchema = z.object({
  provider: z.string(),
  id: z.string(),
  name: z.string(),
  contextWindow: z.nullable(z.number().check(z.gt(0))),
  thinkingLevels: z.array(ThinkingLevelSchema),
  /** Whether the model has a fast mode: quicker answers for about twice the usage. */
  fast: z.optional(z.boolean()),
});

export type ModelOption = z.infer<typeof ModelOptionSchema>;

/** `fast` asks for the model's fast mode where it has one; leaving it out keeps the current choice. */
export const AgentSettingsSchema = z.object({
  provider: z.string().check(z.minLength(1), z.maxLength(100)),
  modelId: z.string().check(z.minLength(1), z.maxLength(200)),
  thinkingLevel: ThinkingLevelSchema,
  fast: z.optional(z.boolean()),
});

export type AgentSettings = z.infer<typeof AgentSettingsSchema>;

/** A model to use; without a thinking level, the instance running it picks one the model has. */
export const ModelChoiceSchema = z.object({
  provider: AgentSettingsSchema.shape.provider,
  modelId: AgentSettingsSchema.shape.modelId,
  thinkingLevel: z.optional(ThinkingLevelSchema),
});

export type ModelChoice = z.infer<typeof ModelChoiceSchema>;

/**
 * How Visor names a model in settings, mentions and tools: `provider/model`, or
 * `provider/model:level` with a thinking level.
 */
export const modelReference = (provider: string, modelId: string, thinkingLevel?: ThinkingLevel) =>
  `${provider}/${modelId}${thinkingLevel ? `:${thinkingLevel}` : ''}`;

const isLevel = (value: string): value is ThinkingLevel =>
  THINKING_LEVELS.some((level) => level === value);

/** A model reference, with or without a mention's `@`. */
export const parseModelReference = (token: string) => {
  const text = token.replace(/^@/, '');
  const slash = text.indexOf('/');

  if (slash <= 0 || slash === text.length - 1) return undefined;

  const provider = text.slice(0, slash);
  const rest = text.slice(slash + 1);
  const colon = rest.lastIndexOf(':');
  const level = colon > 0 ? rest.slice(colon + 1) : '';

  return isLevel(level)
    ? { provider, modelId: rest.slice(0, colon), thinkingLevel: level }
    : { provider, modelId: rest };
};

/**
 * What a workflow the message names did: `switched` moved staged work to it from its first stage,
 * `started` gave a chat its stages, `kept` found the work past its first stage, and `needs-project`
 * found a chat with no project, which can't take stages that change files.
 */
export const WORKFLOW_OUTCOMES = ['switched', 'started', 'kept', 'needs-project'] as const;

export const WorkflowNoteSchema = z.object({
  id: z.string(),
  name: z.string(),
  outcome: z.enum(WORKFLOW_OUTCOMES),
});

/** What the page shows from the outcomes recorded as a message was sent. */
export const SendOutcomeSchema = z.object({
  ids: z.array(z.string()),
  switched: z.optional(ModelChoiceSchema),
  /** The workflow the message named, and what that did. */
  workflow: z.optional(WorkflowNoteSchema),
});

export type SendOutcome = z.infer<typeof SendOutcomeSchema>;

/** What a council's report entry keeps: the run it closes, and the council's name. */
export const CouncilReportSchema = z.object({ run: z.string(), name: z.string() });

export type CouncilReport = z.infer<typeof CouncilReportSchema>;

export const MessageSchema = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant', 'tool', 'system']),
  text: z.string(),
  sendOutcome: z.optional(SendOutcomeSchema),
  shell: z.optional(ShellCommandSchema),
  toolName: z.optional(z.string()),
  toolCallId: z.optional(z.string()),
  toolPhase: z.optional(z.enum(['call', 'result'])),
  toolArguments: z.optional(z.string()),
  /** A finished edit as the tool recorded it: the file's real patch and where it first changed. */
  toolEdit: z.optional(z.object({ patch: z.string(), line: z.optional(z.number()) })),
  /** `workflow`: the app's stage instructions. `agent`: a background subagent's report. */
  source: z.optional(z.enum(['workflow', 'agent'])),
  workflow: z.optional(WorkflowContextSchema),
  agent: z.optional(z.string()),
  /** The linked instance's address, for a report from a chat there rather than a subagent. */
  instance: z.optional(z.string()),
  /** The run of this conversation's split a report came from, and where it stood then. */
  run: z.optional(RunRowSchema),
  /** The council run a report came from, by its id, and the council's name. */
  council: z.optional(CouncilReportSchema),
  error: z.optional(z.boolean()),
  images: z.optional(ImageAttachmentsSchema),
});

export type Message = z.infer<typeof MessageSchema>;

/** `followUp` waits for the turn to end, as messages from Discord or the heartbeat do. */
export const PendingMessageSchema = z.object({
  id: z.string(),
  sendOutcome: z.optional(SendOutcomeSchema),
  text: z.string(),
  images: AmountSchema,
  mode: z.enum(['steer', 'followUp']),
});

export type PendingMessage = z.infer<typeof PendingMessageSchema>;

export const SessionModelUsageSchema = z.object({
  provider: z.string(),
  modelId: z.string(),
  tokens: z.number(),
  cost: z.number(),
});

export type SessionModelUsage = z.infer<typeof SessionModelUsageSchema>;

/** `input` is only what the cache didn't cover. `cost` is at API prices, even on a subscription. */
export const SessionUsageSchema = z.object({
  input: AmountSchema,
  output: AmountSchema,
  cacheRead: z.number(),
  cacheWrite: z.number(),
  /** Thinking tokens, already part of `output`, when a provider reports them. */
  reasoning: z.optional(z.number()),
  cost: AmountSchema,
  models: z.array(SessionModelUsageSchema),
});

export type SessionUsage = z.infer<typeof SessionUsageSchema>;

/** Responses that had to send most of their prompt again, and what those responses cost. */
export const CacheMissesSchema = z.object({ count: z.number(), cost: z.number() });

export type CacheMisses = z.infer<typeof CacheMissesSchema>;

export const CreateTicketSchema = z.object({
  workspaceRuntime: z.optional(WorkspaceRuntimeSchema),
  key: z.string(),
  summary: z.string(),
  description: z.string(),
});

export type CreateTicket = z.infer<typeof CreateTicketSchema>;

/**
 * A repository the owner added, which chats, tickets and local tasks work in. `worktreeFolder` is
 * where its worktrees go, when it doesn't use the default beside it.
 */
export const ProjectSchema = z.object({
  path: z.string(),
  name: z.string(),
  color: z.optional(ProjectColorSchema),
  icon: z.optional(ProjectIconSchema),
  worktreeFolder: z.optional(z.string()),
  /** The workflow its chats and local tasks follow, by id; unset is the default. */
  workflow: z.optional(z.string()),
  /** Why its own worktree folder isn't used, when the folder rules refuse it. */
  worktreeFolderRefused: z.optional(z.string()),
});

export type Project = z.infer<typeof ProjectSchema>;

/**
 * A stored project the folder rules refuse, as one added before the rules could be. Nothing works
 * in it, and it stays until the owner removes it.
 */
export const RefusedProjectSchema = z.object({
  path: z.string(),
  name: z.string(),
  reason: z.string(),
});

export type RefusedProject = z.infer<typeof RefusedProjectSchema>;

/** The comparisons a diff offers by name: `branch` against main, `base` against the branch this one builds on. */
export type NamedDiffScope = 'working' | 'branch' | 'base';

/** A named comparison, or `commit:<id>`: from that commit to the working tree. */
export type DiffScope = NamedDiffScope | `commit:${string}`;

export const DIFF_SCOPE = /^(working|branch|base|commit:[0-9a-f]{7,40})$/;

// One pattern rather than a union of the names and a commit's, since the app's first load carries it.
export const DiffScopeSchema = z.string().check(z.regex(DIFF_SCOPE));

export const WorkspaceDiffSchema = z.discriminatedUnion('available', [
  z.object({ available: z.literal(false), scope: DiffScopeSchema, reason: z.string() }),
  z.object({
    available: z.literal(true),
    scope: DiffScopeSchema,
    patch: z.string(),
    branch: z.string(),
    base: z.string(),
    /** For `base`: the branch compared against. */
    baseBranch: z.optional(z.string()),
    untracked: z.array(z.string()),
    capturedAt: z.string(),
  }),
]);

export type WorkspaceDiff = z.infer<typeof WorkspaceDiffSchema>;
