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
  part: z.optional(
    z.object({ branch: z.optional(z.string()), pullRequest: z.optional(PullRequestSchema) }),
  ),
});

export const TicketServiceSchema = z.object({
  service: z.string(),
  kind: z.optional(z.enum(['api', 'client'])),
  origin: z.string(),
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

export type WorkspaceRuntimeInput = z.infer<typeof WorkspaceRuntimeInputSchema>;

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

export const RUN_STATES = [
  'working',
  'waiting',
  'handed-back',
  'stopped',
  'failed',
  'moved',
] as const;

export type RunState = (typeof RUN_STATES)[number];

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
  provider: z.optional(z.string().check(z.maxLength(100))),
});

export const RemoteWaitingSchema = z.object({
  instance: LinkedPeerSchema,
  chat: z.object({ key: z.string(), summary: z.string() }),
  kind: LinkedWaitingSchema,
});

export type RemoteWaiting = z.infer<typeof RemoteWaitingSchema>;

export const WAITING_WORDS: Record<LinkedWaiting, string> = {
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
  kind: z.enum(['coding', 'general', 'chat']),
  summary: z.string(),
  description: z.string(),
  descriptionDocument: z.optional(z.string()),
  conversationId: z.string(),
  mode: WorkflowModeSchema,
  status: TicketStatusSchema,
  stage: StageSchema,
  workflow: z.optional(z.string()),
  stages: z.array(TicketStageSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
  results: z.array(StageResultSchema),
  completion: z.optional(z.object({ id: z.string(), at: z.string() })),
  ended: z.optional(z.object({ id: z.string(), at: z.string() })),
  heard: z.optional(z.array(z.string())),
  asks: z.optional(z.array(z.string())),
  failure: z.optional(
    z.object({ message: z.string(), at: z.string(), signIn: z.optional(z.literal(true)) }),
  ),
  unseenCompletion: z.optional(z.literal(true)),
  question: z.optional(z.string()),
  dismissedReplies: z.optional(z.string()),
  snoozedUntil: z.optional(z.string().check(z.refine(isDateString))),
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
  pullRequest: z.optional(PullRequestSchema),
  /**
   * Every pull request the conversation is about, in order: earlier stacked parts, others linked in
   * any repository, then the current one. Left out when there are none.
   */
  pullRequests: z.optional(z.array(PullRequestSchema)),
  pushHold: z.optional(z.object({ pull: z.string(), since: z.string() })),
  linkedTicket: z.optional(z.object({ key: z.string(), summary: z.optional(z.string()) })),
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
  splitProposed: z.optional(z.literal(true)),
  runOf: z.optional(
    z.object({
      key: z.string(),
      summary: z.string(),
      stem: z.optional(z.string()),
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
        since: z.optional(z.string()),
        instance: z.optional(RunPeerSchema),
      }),
    ),
  ),
  repliedThere: z.optional(z.literal(true)),
});

export type Ticket = z.infer<typeof TicketSchema>;

export const CONVERSATION_SURFACES = ['voice', 'discord'] as const satisfies readonly ChatOrigin[];

export type TicketState = Omit<Ticket, 'stages'>;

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

export const isGeneralChat = (
  item: Pick<Ticket, 'kind' | 'repository' | 'workspace'> & { sourceRepo?: string },
) => isChat(item) && !item.sourceRepo && !item.repository && !item.workspace;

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

export const hasRepository = (item: Kind & Pick<Ticket, 'repository'>) =>
  requiresRepository(item) || (isChat(item) && Boolean(item.repository));

export const worksInVm = ({ workspace }: Pick<Ticket, 'workspace'>) =>
  workspace !== undefined && isInVm(workspace);

export const keepsFilesInVm = (ticket: Pick<Ticket, 'workspace' | 'workspaceRuntime'>) =>
  worksInVm(ticket) || (!ticket.workspace && runsOffHost(ticket.workspaceRuntime));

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

export const waitsOnOwner = (item: OwnerWait) =>
  Boolean(item.remoteWaiting) ||
  Boolean(item.runsWaiting?.length) ||
  item.unseenCompletion === true ||
  Boolean(item.question) ||
  needsOwnerDecision(item) ||
  (!isChat(item) && item.status === 'waiting');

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

export type CreateTicket = Omit<z.infer<typeof CreateTicketSchema>, 'workspaceRuntime'>;
