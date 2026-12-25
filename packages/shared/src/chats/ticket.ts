import * as z from 'zod/mini';

import { BrowserPartitionSchema } from '../browser/browser-partition';
import { ServiceIdSchema } from '../cli/managed-services';
import { isInVm } from '../vms/in-vm';
import { VmStateSchema } from '../vms/vm-protocol';
import { isDateString, WebUrlSchema } from '../wire';
import { fallbackStageName, StageIdSchema } from '../workflow/workflow-config';
import { WorkflowModeSchema } from '../workflow/workflow-policy';

export const StageSchema = StageIdSchema;

export type Stage = z.infer<typeof StageSchema>;

export const TicketStageSchema = z.object({ id: StageSchema, name: z.string() });

export type TicketStage = z.infer<typeof TicketStageSchema>;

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

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  running: 'Running',
  waiting: 'Waiting for you',
  approval: 'Needs approval',
  stopped: 'Stopped',
  blocked: 'Blocked',
  completed: 'Completed',
};

export const PullRequestSchema = z.object({
  number: z.number(),
  url: z.string(),
  guidedReview: z.optional(z.literal(true)),
});

export type PullRequest = z.infer<typeof PullRequestSchema>;

const StageResultSchema = z.object({
  stage: StageSchema,
  outcome: z.enum(['completed', 'blocked', 'skipped', 'returned']),
  summary: z.string(),
  blockers: z.optional(z.array(z.string())),
  recordedAt: z.string(),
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
  urls: z.array(WebUrlSchema).check(z.minLength(1)),
});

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

export const WorkspaceRuntimeSchema = z.enum(['host', 'vm']);

export type WorkspaceRuntime = z.infer<typeof WorkspaceRuntimeSchema>;

export const RUNTIME_LABELS: Record<WorkspaceRuntime, string> = {
  host: 'This computer',
  vm: 'VM',
};

export const runtimeLabel = (runtime: WorkspaceRuntime = 'host') => RUNTIME_LABELS[runtime];

export const runsOffHost = (runtime: WorkspaceRuntime = 'host') => runtime !== 'host';

export const WorkspaceRuntimeInputSchema = z.strictObject({
  workspaceRuntime: z.optional(WorkspaceRuntimeSchema),
});

export const ChatRuntimeInputSchema = z.extend(WorkspaceRuntimeInputSchema, {
  vm: z.optional(z.string().check(z.startsWith('/'))),
});

export type ChatRuntimeInput = z.infer<typeof ChatRuntimeInputSchema>;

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
  path: z.optional(z.string()),
});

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

export const remoteWaitingLabel = ({ instance, kind }: RemoteWaiting) =>
  `${instance.name} ${WAITING_WORDS[kind]}`;

export const TicketSchema = z.object({
  key: z.string(),
  source: z.enum(['jira', 'local']),
  /** A chat is a free conversation without stages; the others walk the stage workflow. */
  kind: z.enum(['coding', 'general', 'chat']),
  summary: z.string(),
  description: z.string(),
  descriptionDocument: z.optional(z.string()),
  conversationId: z.string(),
  mode: WorkflowModeSchema,
  status: TicketStatusSchema,
  stage: StageSchema,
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
  ended: z.optional(z.object({ id: z.string(), at: z.string() })),
  heard: z.optional(z.array(z.string())),
  asks: z.optional(z.array(z.string())),
  /** Why the latest response failed, such as a provider error; gone once a response succeeds. */
  failure: z.optional(
    z.object({ message: z.string(), at: z.string(), signIn: z.optional(z.literal(true)) }),
  ),
  /** Presentation only: the owner has not viewed this finished response yet. */
  unseenCompletion: z.optional(z.literal(true)),
  /** What the agent ended its turn asking the owner, until they answer; viewing doesn't clear it. */
  question: z.optional(z.string()),
  dismissedReplies: z.optional(z.string()),
  /** Presentation only: left out of Now until this time or a new blocker/approval. */
  snoozedUntil: z.optional(z.string().check(z.refine(isDateString))),
  /** Presentation only: put away until the owner or something that needs them brings it back. */
  archivedAt: z.optional(z.string().check(z.refine(isDateString))),
  blocker: z.optional(z.string()),
  repository: z.optional(z.string()),
  workspace: z.optional(z.string()),
  workspaceRuntime: z.optional(WorkspaceRuntimeSchema),
  vm: z.optional(z.string()),
  vmState: z.optional(VmStateSchema),
  starting: z.optional(z.object({ message: z.string(), error: z.optional(z.string()) })),
  branch: z.optional(z.string()),
  services: z.optional(z.array(TicketServiceSchema)),
  phone: z.optional(z.array(TicketPhoneSchema)),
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
  workspaceMode: z.optional(z.enum(['folder', 'worktree'])),
  plainFolder: z.optional(z.literal(true)),
  browser: z.optional(
    z.object({
      id: z.string(),
      url: z.string(),
      tabs: z.array(BrowserTabSchema),
      active: z.string(),
      /** The pane's profile, set only for a pane on another computer, which made its name. */
      partition: z.optional(BrowserPartitionSchema),
      host: z.optional(z.object({ name: z.string() })),
      driven: z.optional(z.number()),
    }),
  ),
  resolvedComments: z.optional(z.array(ResolvedCommentSchema)),
  agentComments: z.optional(z.array(AgentCommentSchema)),
  commentReplies: z.optional(z.array(CommentReplySchema)),
  origin: z.optional(z.enum(CHAT_ORIGINS)),
  provider: z.optional(z.string()),
  linkedFrom: z.optional(LinkedFromSchema),
  remoteWaiting: z.optional(RemoteWaitingSchema),
  lane: z.optional(z.literal('split')),
  /** Runs it proposed wait for the owner's Start, which its `question` says. */
  splitProposed: z.optional(z.literal(true)),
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
      state: z.optional(z.enum(RUN_STATES)),
    }),
  ),
  runs: z.optional(z.array(RunRowSchema)),
  runsWaiting: z.optional(
    z.array(
      z.object({
        key: z.string(),
        summary: z.string(),
        kind: LinkedWaitingSchema,
        /** When it started this wait, so each new one notifies once. */
        since: z.optional(z.string()),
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

export const CONVERSATION_SURFACES = ['voice', 'discord'] as const satisfies readonly ChatOrigin[];

/**
 * A ticket as the server's own features check it: everything but its stages' names, which come
 * from the workflow. What goes to a client is a whole `Ticket`.
 */
export type TicketState = Omit<Ticket, 'stages'>;

/** `all` runs the workflow's stages; `first` only the stage work starts in; `none` has no stages. */
export const TICKET_KINDS = {
  coding: { stages: 'all', repository: 'required', label: 'Coding' },
  general: { stages: 'first', repository: 'none', label: 'General' },
  chat: { stages: 'none', repository: 'optional', label: 'Chat' },
} as const satisfies Record<
  Ticket['kind'],
  {
    stages: 'all' | 'first' | 'none';
    repository: 'required' | 'optional' | 'none';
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

export const canMarkDone = (item: Kind & Status) => hasStages(item) && item.status !== 'completed';

export const canMoveToProject = (
  item: Kind & Pick<Ticket, 'repository'>,
  projects: readonly unknown[],
) => !hasStages(item) && !item.repository && projects.length > 0;

export const hasPlanningStep = (item: Kind) => TICKET_KINDS[item.kind].stages === 'all';

export const supportsRepository = (item: Kind) => TICKET_KINDS[item.kind].repository !== 'none';

export const requiresRepository = (item: Kind) => TICKET_KINDS[item.kind].repository === 'required';

export const PUSH_HOLD = {
  title: 'Push waits for you',
  about: 'Reply in the conversation to let Visor push its fix.',
};

// Coding tickets have code tools even before setup; chats need an attached repository.
export const hasRepository = (item: Kind & Pick<Ticket, 'repository'>) =>
  requiresRepository(item) || (isChat(item) && Boolean(item.repository));

export const worksInVm = ({ workspace }: Pick<Ticket, 'workspace'>) =>
  workspace !== undefined && isInVm(workspace);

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

export const WorkflowContextSchema = z.object({
  stage: StageSchema,
  ticket: z.optional(z.object({ key: z.string(), summary: z.string(), description: z.string() })),
});

export type WorkflowContext = z.infer<typeof WorkflowContextSchema>;

export const CreateTicketSchema = z.object({
  workspaceRuntime: z.optional(WorkspaceRuntimeSchema),
  key: z.string(),
  summary: z.string(),
  description: z.string(),
});

export type CreateTicket = z.infer<typeof CreateTicketSchema>;
