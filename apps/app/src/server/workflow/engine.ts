import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import {
  AgentDoc,
  configure,
  type Conversation,
  type ConversationId,
  InboxDoc,
  type Tx,
  type UserInput,
} from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { ItemLinks } from '@visor/shared/chats';
import {
  type CommentChange,
  type RestoredMessage,
  RestoredMessageSchema,
} from '@visor/shared/conversation';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import { parseRequest, RequestError, WorkflowControlError } from '@visor/shared/responses';
import {
  readSendMessage,
  SEND_ENTRY,
  sendEntry,
  type SendNote,
  withSendNote,
} from '@visor/shared/send-notes';
import {
  acceptsFeedback,
  type AgentSettings,
  isChat,
  isChatKind,
  isGeneralChat,
  requiresRepository,
  type Stage,
  type Ticket,
  type WorkflowContext,
} from '@visor/shared/types';
import {
  findStage,
  firstStage,
  stageNeedsApproval,
  type WorkflowChoice,
  type WorkflowStage,
} from '@visor/shared/workflow-config';
import type { WorkflowMode } from '@visor/shared/workflow-policy';

import { isArchived } from '@/server/archive/archive';
import type { OwnerPrincipal } from '@/server/auth/principal';
import type { ChatScopes } from '@/server/chats/scope';
import { readTicket } from '@/server/conversations/tickets';
import { CouncilDoc } from '@/server/council/documents';
import { removeRunWorktrees } from '@/server/council/worktrees';
import { configureModel } from '@/server/models/agent-model';
import { FastDoc } from '@/server/models/fast-mode';
import { providerTraits } from '@/server/models/provider-traits';
import { SplitDoc, type StoredRun } from '@/server/orchestration/documents';
import { splitStageNote } from '@/server/orchestration/stages';
import { PlanningSourcesSchema } from '@/server/planning/sources';
import type { FeatureContext } from '@/server/runtime/feature-context';
import type { Workspaces } from '@/server/workspaces/managed';

import { removeArtifacts } from './artifacts';
import { addOwnerTodo } from './checklist';
import { changeAgentComment, noteSentComments } from './code-comments';
import {
  BoardDoc,
  isOwnerMessage,
  ItemDoc,
  releaseHoldTo,
  requireItem,
  type StoredItem,
  textBlocks,
  ticketId,
  TodosDoc,
  userText,
  WORKFLOW_ENTRY,
  WorkspaceDoc,
} from './documents';
import { itemWorkflow } from './item-workflow';
import { relinkTickets } from './linked-tickets';
import { addPull, pullRequestsOf, removePull } from './pulls';
import { type SendNow } from './send-now';
import { createServiceStarts, type ServiceStarts } from './service-starts';
import {
  ARTIFACT_GUIDANCE,
  kickoffPrompt,
  type ReadWorkflows,
  runKickoffPrompt,
  type StageCouncil,
  stageInstructions,
  workflowContext,
} from './transitions';

const logger = getLogger(['visor', 'workflow', 'engine']);

type Admission = {
  key: string;
  source: 'jira' | 'local';
  kind: Ticket['kind'];
  summary: string;
  description: string;
  sourceRepo?: string;
  /**
   * Every project a Jira ticket's key links, `sourceRepo` first, when there's more than one. Its
   * agent hears them and may move the ticket to another before its worktree exists.
   */
  projectChoices?: string[];
  /** The workflow its stages follow, by id; none for the default, and for a chat. */
  workflow?: string;
  /** Every workflow the agent may move staged work to on the owner's word. */
  workflowChoices?: WorkflowChoice[];
  /** The conversation that started it as one of its split's runs. */
  runOf?: Ticket['runOf'];
  /** A run's stages, set from the start: the part of its workflow it does for the split. */
  plan?: string[];
  /** The branch a run that moved carries on from, instead of naming one of its own. */
  carry?: string;
  /** A run a chat started that goes on to publish its own part, so it opens its own pull request. */
  publishes?: true;
  /** The mode it starts in; unset is the owner's default. */
  mode?: WorkflowMode;
  images?: ImageAttachment[];
  sendNote?: SendNote;
  workspaceMode?: Ticket['workspaceMode'];
  workspaceRuntime?: Ticket['workspaceRuntime'];
  /** A worktree that already exists, which a chat starts in rather than making its own. */
  workspace?: string;
  branch?: string;
  plainFolder?: true;
  /** The model a new chat starts with, chosen before its first message. */
  agent?: AgentSettings;
  /** A chat that waits for its first message, not answering its description. */
  quiet?: true;
  linkedTicket?: Ticket['linkedTicket'];
  linkedTickets?: Ticket['linkedTickets'];
  pullRequest?: Ticket['pullRequest'];
  /** Pull requests linked beside `pullRequest` from the start. */
  linkedPulls?: StoredItem['linkedPulls'];
  origin?: Ticket['origin'];
  planningSources?: StoredItem['planningSources'];
  /** A chat a ticket's agent started keeps the ticket's hard rules (see guard.ts). */
  guarded?: true;
  /** Its first message is text the owner didn't write, so nothing in it is read, comment ids too. */
  literal?: true;
  /** A sandboxed cron's chat, or one a sandboxed chat started: its tools work in the sandbox. */
  sandboxed?: true;
  /** A chat a cron's or the heartbeat's chat started, so its cost is an automatic run's too. */
  unattended?: true;
  /**
   * A memory review's chat: its file tools write nothing, and its commands can read these folders,
   * the project and its worktrees, and change nothing in them.
   */
  readOnly?: string[];
};

/** Runs inside the commit that creates a new item, so whatever it records exists only with it. */
export type AdmissionLink = (tx: Tx, key: string) => Promise<void>;

const whereToEdit = (mode: Ticket['workspaceMode'], plainFolder?: true) => {
  if (plainFolder)
    return 'Edit directly in the working directory. It is not a git repository, so there are no worktrees: never call `prepare_workspace`.';

  return mode === 'worktree'
    ? 'Work in your own worktree. If it does not exist yet, call `prepare_workspace` with a short branch name before editing.'
    : 'Edit directly in the working directory unless the owner asks for a worktree; then call `prepare_workspace` with a short branch name.';
};

const SPLIT_GUIDANCE =
  'When the owner asks to start runs for parts of the work, to spin one off, or to split it into runs, propose them with `propose_split`, loaded with tool_search: each run is a conversation of its own, in its own worktree when it has a project, that follows its own workflow and stops after the stage its line says, then reports back here. This chat stays a chat. When work clearly comes apart and they haven\'t asked, end your turn with `suggest_replies` and a question like "Split this into 3 runs?" instead. Nothing starts until the owner presses Start.';

const splitsHere = (chat: Pick<StoredItem, 'origin' | 'sandboxed' | 'runOf' | 'readOnly'>) =>
  chat.origin !== 'agent' && !chat.sandboxed && !chat.readOnly && !chat.runOf;

// A chat is plain Pi in a folder: no stages, and links to tickets and PRs when they come up.
const chatInstructions = (mode: Ticket['workspaceMode'], splits: boolean, plainFolder?: true) =>
  [
    'This is an open conversation with the owner, without workflow stages. Never call `stage_report`.',
    whereToEdit(mode, plainFolder),
    !plainFolder &&
      'Create worktrees only with `prepare_workspace`, not with git or `visor` yourself, so the owner sees their diff in the app. Manage their services as its report says.',
    'When the work concerns a Jira ticket, call `link` with kind `ticket` and its key as `target`. After you open a pull request, call `link` with kind `pull_request` and its URL as `target`. Use `link` with kind `url` or `container` for other URLs or Docker names; optional `title` labels them and `remove: true` removes them. Managed services and containers appear automatically. The owner sees these links beside the conversation.',
    ARTIFACT_GUIDANCE,
    splits && SPLIT_GUIDANCE,
  ]
    .filter(Boolean)
    .join('\n');

// A general chat is the bot: its own folder, and no repository work.
const generalInstructions = (splits: boolean) =>
  [
    "This is an open conversation with the owner, without workflow stages. It isn't in a project: you work in your own folder, not in the owner's repositories.",
    'When the owner wants changes to a repository, suggest moving this chat into that project, where the development tools are.',
    ARTIFACT_GUIDANCE,
    splits && SPLIT_GUIDANCE,
  ]
    .filter(Boolean)
    .join('\n');

// A general chat's scope; the day's voice chat starts with its tools loaded.
const generalScope = (scopes: ChatScopes, origin: Admission['origin']) =>
  origin === 'voice' ? scopes.voice : scopes.general;

// Staged items get theirs from their stage; chats know where they work from the start.
const admissionInstructions = (input: Admission, splits: boolean) => {
  if (isGeneralChat(input)) return { instructions: generalInstructions(splits) };

  return isChat(input)
    ? { instructions: chatInstructions(input.workspaceMode, splits, input.plainFolder) }
    : {};
};

const userContent = (text: string, images: ImageAttachment[] = []) =>
  images.length
    ? [...textBlocks(text), ...images.map((image) => ({ type: 'image' as const, ...image }))]
    : text;

type EngineOptions = FeatureContext & {
  sendNow: Pick<SendNow, 'send'>;
  workspaces: () => Workspaces;
  agentDefaults: (requested?: AgentSettings) => Promise<AgentSettings>;
  defaultMode: () => Promise<WorkflowMode>;
  /** The owner's workflows: what each stage tells the agent and which stages run. */
  workflows: ReadWorkflows;
  /** Releases, or with `remove` removes, runs on other instances; says which stay where. */
  releaseRemote?: (
    origin: string,
    runs: readonly StoredRun[],
    remove?: boolean,
  ) => Promise<string[]>;
  /** General chats' own folder, outside every project, where tasks without one research too. */
  chatWorkspace: () => Promise<string>;
  scopes: ChatScopes;
  stageCouncil?: StageCouncil;
};

// What a stage begins with: the council it names goes up first, and the line about it follows.
const beginStage = async (
  options: EngineOptions,
  conversation: ConversationId,
  stage: WorkflowStage | undefined,
  text: string,
) => {
  const line = await options.stageCouncil?.(conversation, stage);

  return line ? `${text}\n\n${line}` : text;
};

type Tickets = Readonly<Record<string, ConversationId>>;

// The board's keys, followed as they change rather than read whole on every lookup: streams, chat
// turns and actions look a conversation up by key many times a second.
const followBoard = (options: EngineOptions) => {
  let tickets: Tickets | undefined;
  let following: Promise<unknown> | undefined;

  const follow = () =>
    options
      .harness()
      .observeDoc(
        BoardDoc,
        options.root().id,
        {
          advance: (call) => {
            if (call.kind === 'value') tickets = call.value.tickets;
          },
          end: () => {
            tickets = undefined;
            following = undefined;
          },
        },
        options.context,
      )
      .then((observation) => {
        tickets ??= observation?.value.tickets;

        if (!observation) following = undefined;
      });

  return async (key: string) => {
    // A failed follow is logged and tried again on the next lookup; this one reads the board.
    following ??= follow().catch((error: unknown) => {
      logger.warning('Visor could not follow the board: {error}', { error });
      following = undefined;
    });
    await following;

    return ticketId(
      tickets
        ? { tickets }
        : await options.harness().snapshot(BoardDoc, options.root().id, options.context),
      key,
    );
  };
};

const boards = new WeakMap<EngineOptions, ReturnType<typeof followBoard>>();

const conversationFor = async (options: EngineOptions, key: string) => {
  const { context } = options;
  const harness = options.harness();
  let lookup = boards.get(options);

  if (!lookup) {
    lookup = followBoard(options);
    boards.set(options, lookup);
  }

  const id = await lookup(key);
  const item = id && (await harness.snapshot(ItemDoc, id, context))?.item;

  const conversation = item ? await harness.conversation(item.conversationId, context) : undefined;

  if (!conversation) throw new RequestError('not-found', 'Ticket not found.');

  return conversation;
};

const update = async (
  { context, workflows }: EngineOptions,
  conversation: Conversation,
  change: (item: StoredItem) => void,
) => {
  const read = await workflows();

  return conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    change(item);
    item.updatedAt = new Date().toISOString();

    return readTicket(tx, conversation.id, read);
  }, context);
};

const send = async (
  options: EngineOptions,
  conversation: Conversation,
  content: string,
  requestId: string,
  whenBusy: 'steer' | 'followUp' = 'followUp',
  images?: ImageAttachment[],
  note?: SendNote,
) => {
  const entry = sendEntry(content, note);

  await conversation.submit(
    {
      type: 'input',
      content: userContent(note ? withSendNote(content, note) : content, images),
      requestId,
      whenBusy,
      entry,
    },
    options.context,
  );
};

// Stage instructions the app sends show as workflow cards, not as the owner's messages.
const instruct = async (
  options: EngineOptions,
  conversation: Conversation,
  content: string,
  requestId: string,
  workflow: WorkflowContext,
  images?: ImageAttachment[],
) => {
  await conversation.submit(
    {
      type: 'input',
      content: userContent(content, images),
      requestId,
      entry: { kind: WORKFLOW_ENTRY, data: workflow },
    },
    options.context,
  );
};

const admissionFields = ({
  sourceRepo,
  workflow,
  projectChoices: _projectChoices,
  workflowChoices: _workflowChoices,
  plan,
  carry: _carry,
  publishes: _publishes,
  mode: _mode,
  images: _images,
  agent: _agent,
  sendNote: _sendNote,
  literal: _literal,
  planningSources: references,
  ...fields
}: Admission) => {
  const planningSources =
    references === undefined ? undefined : parseRequest(PlanningSourcesSchema, references);

  return {
    ...fields,
    workspaceRuntime: fields.workspaceRuntime ?? ('host' as const),
    ...(sourceRepo ? { sourceRepo } : {}),
    ...(workflow ? { workflow } : {}),
    ...(plan ? { stagePlan: [...plan], stageOutline: [...plan] } : {}),
    ...(planningSources ? { planningSources } : {}),
  };
};

const createItem = async (
  options: EngineOptions,
  root: Conversation,
  input: Admission,
  owner: { principal: OwnerPrincipal; stage: Stage },
  link?: AdmissionLink,
) => {
  const fields = admissionFields(input);
  const agent = await options.agentDefaults(input.agent);
  const mode = input.mode ?? (await options.defaultMode());
  const general = isGeneralChat(input);
  const splits = splitsHere(input);

  const cwd =
    (general ? undefined : (input.workspace ?? input.sourceRepo)) ??
    (await options.chatWorkspace());

  return root.commit(async (tx) => {
    const board = await tx.doc(BoardDoc, root.id);
    const existing = board.tickets[input.key];

    // Checked again inside the commit: two quick starts of one key make one item.
    if (existing && (await tx.doc(ItemDoc, existing)).item) return existing;

    await link?.(tx, input.key);

    const conversation = await tx.createConversation({ ownership: { kind: 'ownerless' } });
    const now = new Date().toISOString();

    await configureModel(tx, conversation.id, {
      model: { provider: agent.provider, modelId: agent.modelId },
      thinkingLevel: agent.thinkingLevel,
      cwd,
      ...(general ? generalScope(options.scopes, input.origin) : options.scopes.work),
      ...admissionInstructions(input, splits),
    });

    if (agent.fast) (await tx.doc(FastDoc, conversation.id)).on = true;

    const item: StoredItem = {
      ...fields,
      conversationId: conversation.id,
      owner: owner.principal,
      mode,
      status: 'running',
      // Chats have no stages, but every item names one: where staged work would start.
      stage: owner.stage,
      results: [],
      createdAt: now,
      updatedAt: now,
    };

    if (isChat(input) && !input.literal) noteSentComments(item, input.description);

    (await tx.doc(ItemDoc, conversation.id)).item = item;
    board.tickets[input.key] = conversation.id;

    return conversation.id;
  }, options.context);
};

// `kickoffNote` runs once the item exists and before its first message, for work elsewhere that
// links back to it, like hand-offs to other instances.
const admit = async (
  options: EngineOptions,
  input: Admission,
  owner: OwnerPrincipal,
  link?: AdmissionLink,
  kickoffNote?: () => Promise<SendNote>,
): Promise<Ticket> => {
  const { context } = options;
  const harness = options.harness();
  const root = options.root();
  const workflowOf = await options.workflows();
  const workflow = workflowOf(input.workflow);
  const existing = ticketId(await harness.snapshot(BoardDoc, root.id, context), input.key);

  if (
    existing &&
    (await harness.snapshot(ItemDoc, existing, context))?.item &&
    (await harness.commit((tx) => tx.submissionByRequest(existing, `kickoff:${existing}`), context))
  )
    return harness.commit((tx) => readTicket(tx, existing, workflowOf), context);

  if (requiresRepository(input) && !input.sourceRepo)
    throw new WorkflowControlError(
      'unavailable',
      'Choose a project before starting a coding task.',
    );

  const first = input.plan?.[0] ?? firstStage(workflow).id;
  const id = await createItem(options, root, input, { principal: owner, stage: first }, link);
  const conversation = await harness.conversation(id, context);

  if (!conversation) throw new Error('The new ticket conversation is missing.');

  const { kind } = input;

  if (isChatKind(kind)) {
    if (!input.quiet)
      await send(
        options,
        conversation,
        input.description,
        `kickoff:${id}`,
        'followUp',
        input.images,
        kickoffNote ? await kickoffNote() : input.sendNote,
      );
  } else
    await instruct(
      options,
      conversation,
      await beginStage(
        options,
        id,
        findStage(workflow, first),
        input.runOf && input.plan
          ? runKickoffPrompt(
              {
                ...input,
                kind,
                runOf: input.runOf,
                ...(input.carry ? { carry: input.carry } : {}),
              },
              workflow,
              input.plan,
              input.publishes,
            )
          : kickoffPrompt({ ...input, kind }, workflow),
      ),
      `kickoff:${id}`,
      workflowContext(first, input),
      input.images,
    );

  return harness.commit((tx) => readTicket(tx, id, workflowOf), context);
};

// What the model reads after the owner's message about the state it's sent in, after the sender's
// own asides. They go in the send note so the transcript shows only what the owner typed.
const withEngineAsides = (
  note: SendNote | undefined,
  ticket: Pick<Ticket, 'status' | 'stage'>,
  services: { restarting: boolean; failed?: string },
): SendNote | undefined => {
  const asides = [
    ...(note?.asides ?? []),
    ...(ticket.status === 'approval'
      ? [`(The ${ticket.stage} stage is not approved yet. Answer without starting it.)`]
      : []),
    ...(services.failed
      ? [
          `(The worktree's dev services didn't start again: ${services.failed} Don't rely on them; tell the owner if the work needs them.)`,
        ]
      : []),
    ...(services.restarting
      ? [
          "(The worktree's dev services are starting again and can take a minute. Check they're up before relying on them, and tell the owner if they don't come up.)",
        ]
      : []),
  ];

  return asides.length ? { ...note, asides } : note;
};

/**
 * Whether the worktree has dev services to bring back that aren't up: some it runs, or a container
 * not yet started. One with none never has `services`, so that alone doesn't say they're down.
 */
const servicesDown = async (
  options: EngineOptions,
  id: ConversationId,
  item: Pick<Ticket, 'services' | 'workspace' | 'container'>,
) => {
  if (item.services !== undefined || !item.workspace) return false;

  const doc = await options.harness().snapshot(WorkspaceDoc, id, options.context);

  return Boolean(doc?.services?.length) || (doc?.mode === 'container' && !item.container);
};

/**
 * Brings a working or blocked conversation's worktree services back once its page opens, after
 * Visor started again without them, so they're up by the time the owner writes. Only the
 * conversations the owner opens start theirs, never every one at once, and never an archived one.
 */
const warmServices = async (options: EngineOptions, starts: ServiceStarts, key: string) => {
  const conversation = await conversationFor(options, key);
  const item = (await options.harness().snapshot(ItemDoc, conversation.id, options.context))?.item;

  if (!item || !['running', 'blocked'].includes(item.status)) return;

  if (!(await servicesDown(options, conversation.id, item))) return;

  if (await isArchived(options.harness(), options.root().id, key, options.context)) return;

  starts.start(conversation.id);
};

const message = async (
  options: EngineOptions,
  starts: ServiceStarts,
  key: string,
  content: string,
  whenBusy: 'steer' | 'followUp',
  requestId: string,
  images?: ImageAttachment[],
  note?: SendNote,
  fromOwner = false,
) => {
  const conversation = await conversationFor(options, key);

  let running = false;

  const ticket = await update(options, conversation, (item) => {
    if (['blocked', 'stopped'].includes(item.status)) {
      item.status = 'running';
      delete item.blocker;
    }

    // The stored status: an idle running item shows as waiting, and a reply resumes it too.
    running = item.status === 'running';
    noteSentComments(item, content);

    // Marked before it goes in, so the agent never reads the owner's words before they count.
    if (fromOwner) item.ownerReplied = true;
  });

  // The owner's message goes in at once rather than after the worktree's dev services, which can
  // take half a minute: they start again beside it, and the agent hears they may not be up yet.
  const failed = starts.takeFailure(conversation.id);
  const restarting = running && (await servicesDown(options, conversation.id, ticket));

  if (restarting) starts.start(conversation.id);

  await send(
    options,
    conversation,
    content,
    requestId,
    whenBusy,
    images,
    withEngineAsides(note, ticket, { restarting, ...(failed ? { failed } : {}) }),
  );

  return ticket;
};

// Feedback the heartbeat hands over: pushes wait for the owner before the conversation sees it. A
// conversation that moved to waiting on the owner while the heartbeat read its pull request is
// left alone, so the feedback doesn't undo their blocker or approval; it comes once it runs again.
const handOff = async (
  options: EngineOptions,
  starts: ServiceStarts,
  key: string,
  content: string,
  pull: string,
  requestId: string,
) => {
  const conversation = await conversationFor(options, key);

  const held = await conversation.commit(async (tx) => {
    // Handed over already, before a restart: the hold and the conversation have moved on since.
    if (await tx.submissionByRequest(conversation.id, requestId)) return 'sent';

    const item = await requireItem(tx, conversation.id);

    if (!acceptsFeedback(item)) return 'refused';

    item.pushHold = { pull, since: new Date().toISOString() };
    item.updatedAt = new Date().toISOString();

    return 'held';
  }, options.context);

  if (held === 'held') await message(options, starts, key, content, 'followUp', requestId);

  return held !== 'refused';
};

// The owner's reply is their review, so the conversation may push again if it says to. The hold is
// kept with the reply's request, in case the owner withdraws it before it's read.
const releasePushes = async (
  { context }: EngineOptions,
  conversation: Conversation,
  requestId: string,
) =>
  conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    if (!item.pushHold) return;

    item.releasedHold = { ...item.pushHold, requestId };
    delete item.pushHold;
  }, context);

// The instruction goes in before the item runs again, under a request for this approval, so a
// retry after a failure between them sends it once.
const approve = async (options: EngineOptions, key: string, shown?: string) => {
  const conversation = await conversationFor(options, key);
  const item = (await options.harness().snapshot(ItemDoc, conversation.id, options.context))?.item;

  if (item?.status !== 'approval')
    throw new WorkflowControlError('stale', 'This ticket is not waiting for approval.');

  if (shown !== undefined && shown !== item.stage)
    throw new WorkflowControlError('stale', 'This ticket has moved on to another stage.');

  const { stage } = item;
  // Every move into approval records a result, so its time names this approval.
  const since = item.results.at(-1)?.recordedAt ?? item.updatedAt;
  const workflow = itemWorkflow(await options.workflows(), item);
  const split = await options.harness().snapshot(SplitDoc, conversation.id, options.context);
  const note = splitStageNote(split?.runs ?? [], item, workflow, split?.stem);
  const instructions = stageInstructions(stage, workflow, pullRequestsOf(item));

  await instruct(
    options,
    conversation,
    await beginStage(
      options,
      conversation.id,
      findStage(workflow, stage),
      `Approved. ${note ? `${instructions}\n\n${note}` : instructions}`,
    ),
    `approve:${conversation.id}:${stage}:${since}`,
    workflowContext(stage),
  );
  await update(options, conversation, (current) => {
    if (current.status === 'approval' && current.stage === stage) current.status = 'running';
  });
};

// Stop ends the current response; the item waits for the owner, whose reply carries on. Inputs
// that aren't the owner's, like a subagent's report, go back in as writes once it has stopped,
// since a write sent while the turn runs waits behind it. They land without starting a turn, so
// the owner's reply finds them there.
const stop = async (options: EngineOptions, key: string) => {
  const conversation = await conversationFor(options, key);

  const inbox = await options.harness().snapshot(InboxDoc, conversation.id, options.context);

  await conversation.abort(options.context, { background: true });

  for (const input of inbox?.items ?? []) {
    if (input.mode === 'write' || !input.entry || input.entry.kind === SEND_ENTRY) continue;

    await conversation.submit(
      {
        type: 'write',
        requestId: `stopped:${input.id}`,
        entry: {
          kind: input.entry.kind,
          ...(input.entry.data === undefined ? {} : { data: input.entry.data }),
          model: [{ role: 'user', content: input.content as UserInput, timestamp: Date.now() }],
        },
      },
      options.context,
    );
  }
};

// Summarizes the conversation so far, with the owner's focus if given. It runs alongside a turn
// and its summary goes in when the conversation is next idle.
const compact = async (options: EngineOptions, key: string, instructions?: string) => {
  const conversation = await conversationFor(options, key);
  const agent = await options.harness().snapshot(AgentDoc, conversation.id, options.context);

  // A provider that is the agent summarizes its own session when asked, so it's asked to, and
  // Visor writes no prompt.
  if (providerTraits(agent?.model?.provider).turnTool) {
    await send(
      options,
      conversation,
      `/compact${instructions ? ` ${instructions}` : ''}`,
      crypto.randomUUID(),
    );

    return;
  }

  await conversation.compact(instructions, options.context);
};

// A message the owner sent while the agent works waits in the inbox until the next tool boundary.
// Until it's read, the owner can take it back; it settles unanswered, as an abort's inputs do.
const withdraw = async (
  options: EngineOptions,
  key: string,
  id: string,
): Promise<RestoredMessage> => {
  const conversation = await conversationFor(options, key);

  return conversation.commit(async (tx) => {
    // Every read before the first write, as a commit requires.
    const inbox = await tx.doc(InboxDoc, conversation.id);
    const stored = await requireItem(tx, conversation.id);
    const index = inbox.items.findIndex((item) => String(item.id) === id && isOwnerMessage(item));
    const item = inbox.items[index];

    if (!item || !isOwnerMessage(item))
      throw new WorkflowControlError('stale', 'Visor has already read that message.');

    await releaseHoldTo(tx, stored, { withdrawn: [item.id] });

    inbox.items.splice(index, 1);
    tx.settleSubmission(item.id, { status: 'unanswered', reason: 'withdrawn' });

    return RestoredMessageSchema.parse({
      content: readSendMessage(userText(item.content), item.entry).text,
      images:
        typeof item.content === 'string'
          ? []
          : item.content.flatMap((block) =>
              block.type === 'image' ? [{ data: block.data, mimeType: block.mimeType }] : [],
            ),
    });
  }, options.context);
};

const setMode = async (options: EngineOptions, key: string, mode: WorkflowMode) => {
  const conversation = await conversationFor(options, key);

  const ticket = await update(options, conversation, (item) => {
    item.mode = mode;
  });

  if (mode !== 'auto' || ticket.status !== 'approval') return;

  const workflow = itemWorkflow(await options.workflows(), ticket);

  if (!stageNeedsApproval(mode, findStage(workflow, ticket.stage))) await approve(options, key);
};

/**
 * A split's runs here outlive the conversation that started them once it is gone or a chat again:
 * the ones still working stop, having nobody to hand back to, and every one stands on its own,
 * in Needs you and notices like any other work. Its split is cleared.
 */
const releaseRuns = async (
  options: EngineOptions,
  key: string,
  conversation: Conversation,
  remove = false,
) => {
  const split = await options.harness().snapshot(SplitDoc, conversation.id, options.context);
  const stayed = (await options.releaseRemote?.(key, split?.runs ?? [], remove)) ?? [];

  for (const run of split?.runs ?? []) {
    const found = !run.instance && (await conversationFor(options, run.key).catch(() => undefined));

    if (!found) continue;

    if (run.state === 'working') await found.abort(options.context, { background: true });

    await found.commit(async (tx) => {
      const item = await requireItem(tx, found.id);

      if (run.state === 'working') item.status = 'stopped';

      delete item.runOf;
    }, options.context);
  }

  if (split?.runs.length || split?.proposal)
    await conversation.commit(async (tx) => {
      const stored = await tx.doc(SplitDoc, conversation.id);

      stored.runs = [];
      delete stored.proposal;
    }, options.context);

  return stayed;
};

// Its councils' worker worktrees go with it; its own worktree stays.
const removeCouncilWorktrees = async (options: EngineOptions, conversation: Conversation) => {
  const council = await options.harness().snapshot(CouncilDoc, conversation.id, options.context);

  for (const run of council?.runs ?? []) await removeRunWorktrees(run);
};

/**
 * Removes the ticket from the board; its conversation and worktree stay on disk, though its
 * councils' worker worktrees go. With `runs`, its runs on other instances go too, and it says
 * which stay where.
 */
const remove = async (options: EngineOptions, starts: ServiceStarts, key: string, runs = false) => {
  const { context } = options;
  const conversation = await conversationFor(options, key);
  const stayed = await releaseRuns(options, key, conversation, runs);

  await conversation.abort(context, { background: true });
  await removeCouncilWorktrees(options, conversation);
  // A start from its page opening holds the worktree's lock, so Remove waits for it to finish.
  await starts.underway(conversation.id);
  await options.workspaces().remove(conversation.id, context);
  await conversation.commit((tx) => removeArtifacts(tx, conversation.id), context);
  await options.root().commit(async (tx) => {
    delete (await tx.doc(BoardDoc, options.root().id)).tickets[key];
  }, context);

  return stayed;
};

// A general chat moves into a project: Visor carries on in that repository's folder.
const moveToProject = async (options: EngineOptions, key: string, folder: string) => {
  const conversation = await conversationFor(options, key);
  const workflowOf = await options.workflows();

  return conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    if (!isChat(item) || item.sourceRepo)
      throw new WorkflowControlError('stale', 'Only a chat outside a project can move into one.');

    item.sourceRepo = folder;
    item.workspaceMode = 'folder';
    item.updatedAt = new Date().toISOString();
    await configure(tx, conversation.id, {
      cwd: folder,
      instructions: chatInstructions('folder', splitsHere(item)),
      ...options.scopes.work,
    });

    return readTicket(tx, conversation.id, workflowOf);
  }, options.context);
};

// A staged item leaves the workflow as a plain chat, keeping its session, folder and worktree.
// `leave` takes it off the board in the same commit.
const continueAsChat = async (
  options: EngineOptions,
  key: string,
  leave: (tx: Tx) => Promise<void>,
) => {
  const conversation = await conversationFor(options, key);
  const chatWorkspace = await options.chatWorkspace();
  const workflowOf = await options.workflows();

  await conversation.abort(options.context, { background: true });
  await releaseRuns(options, key, conversation);

  return conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    if (isChat(item)) throw new WorkflowControlError('stale', 'This is already a chat.');

    await leave(tx);
    delete item.lane;
    delete item.runsWaiting;
    delete item.runs;

    const mode = item.workspace ? 'worktree' : 'folder';

    item.kind = 'chat';
    item.workspaceMode = mode;
    item.status = 'running';
    delete item.blocker;
    item.updatedAt = new Date().toISOString();

    const splits = splitsHere(item);

    // Without a repository it's a general chat now, so it becomes the bot's.
    await configure(
      tx,
      conversation.id,
      isGeneralChat(item)
        ? {
            instructions: generalInstructions(splits),
            cwd: chatWorkspace,
            ...options.scopes.general,
          }
        : { instructions: chatInstructions(mode, splits) },
    );

    return readTicket(tx, conversation.id, workflowOf);
  }, options.context);
};

const stageChat = async (
  tx: Tx,
  conversationId: ConversationId,
  item: StoredItem,
  task: Parameters<typeof startStages>[2],
  stage: Stage,
) => {
  const workspace = await tx.doc(WorkspaceDoc, conversationId);

  item.workspaceRuntime = workspace.workspace
    ? (workspace.mode ?? 'host')
    : (task.workspaceRuntime ?? 'host');
  item.kind = item.sourceRepo ? 'coding' : 'general';
  item.summary = task.summary;
  item.description = task.description;
  item.status = 'running';
  item.stage = stage;
  item.results = [];
  // A chat that ran its stages before plans them again from the workflow it starts on now.
  delete item.stagePlan;
  delete item.stageOutline;
  delete item.lane;
  // What the owner said in the chat came before the stages, as a Jira ticket's text does.
  delete item.ownerReplied;

  if (task.workflow) item.workflow = task.workflow;
  else delete item.workflow;

  item.updatedAt = new Date().toISOString();
  delete item.blocker;
  delete item.workspaceMode;
  delete item.guarded;

  return item.kind;
};

// A chat that takes on stages runs them in its own conversation, so Visor keeps every turn,
// link and worktree it had. A chat without a repository becomes a read-only general task.
const startStages = async (
  options: EngineOptions,
  key: string,
  task: {
    summary: string;
    description: string;
    repository?: string;
    images?: ImageAttachment[];
    workspaceRuntime?: Ticket['workspaceRuntime'];
    workflow?: string;
    workflowChoices?: WorkflowChoice[];
  },
) => {
  const conversation = await conversationFor(options, key);
  const workflowOf = await options.workflows();
  const workflow = workflowOf(task.workflow);
  const first = firstStage(workflow).id;

  const { ticket, kind } = await conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    if (!isChat(item))
      throw new WorkflowControlError('stale', 'This chat has already started its stages.');

    if (item.sourceRepo !== task.repository)
      throw new WorkflowControlError(
        'invalid-request',
        "Set the card's repository to the chat's before starting it.",
      );

    const general = isGeneralChat(item);
    const staged = await stageChat(tx, conversation.id, item, task, first);

    // Staged items take their instructions from each stage, and a general chat gets the work tools.
    await configure(tx, conversation.id, {
      instructions: null,
      ...(general ? options.scopes.work : {}),
    });

    return { ticket: await readTicket(tx, conversation.id, workflowOf), kind: staged };
  }, options.context);

  await instruct(
    options,
    conversation,
    await beginStage(
      options,
      conversation.id,
      findStage(workflow, first),
      [
        'This task continues the conversation above. Build on what it already settled, and keep its worktree and branch if it has one.',
        kickoffPrompt({ ...ticket, kind, workflowChoices: task.workflowChoices }, workflow),
      ].join('\n\n'),
    ),
    // A chat can take on stages again after it went back to being a chat.
    `stages:${conversation.id}:${ticket.updatedAt}`,
    workflowContext(first, ticket),
    task.images,
  );

  return ticket;
};

const link = async (options: EngineOptions, key: string, links: ItemLinks) =>
  update(options, await conversationFor(options, key), (item) => {
    relinkTickets(item, links);

    if (links.pullRequest === null && item.pullRequest) removePull(item, item.pullRequest.url);
    else if (links.pullRequest) addPull(item, links.pullRequest);

    for (const pull of links.pullRequests ?? []) addPull(item, pull);

    if (links.unlinkPullRequest) removePull(item, links.unlinkPullRequest);
  });

// The owner's own hand on the agent's comments. It leaves `updatedAt` be, since clearing a card
// shouldn't bring the conversation back up its list.
const codeComment = async (options: EngineOptions, key: string, change: CommentChange) => {
  const conversation = await conversationFor(options, key);
  const workflowOf = await options.workflows();

  return conversation.commit(async (tx) => {
    changeAgentComment(await requireItem(tx, conversation.id), change, new Date().toISOString());

    return readTicket(tx, conversation.id, workflowOf);
  }, options.context);
};

// Like a comment, a new name leaves `updatedAt` be so the chat stays where it was in its list.
const rename = async (options: EngineOptions, key: string, title: string) => {
  const conversation = await conversationFor(options, key);
  const workflowOf = await options.workflows();

  return conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    if (!isChat(item)) throw new WorkflowControlError('stale', 'Only a chat can be renamed.');

    item.summary = title;

    return readTicket(tx, conversation.id, workflowOf);
  }, options.context);
};

const addTodo = async (options: EngineOptions, key: string, subject: string) => {
  const conversation = await conversationFor(options, key);

  await conversation.commit(async (tx) => {
    const todos = await tx.doc(TodosDoc, conversation.id);

    addOwnerTodo(todos, subject);
  }, options.context);
};

export const createEngine = (options: EngineOptions) => {
  const { send } = options.sendNow;

  const starts = createServiceStarts((id) =>
    options.workspaces().startServices(id, BACKGROUND_CONTEXT),
  );

  return {
    /** The owner's workflows, which name each ticket's stages. */
    workflows: options.workflows,
    /**
     * Every stage that begins goes through here: it puts up the card of the council the stage
     * names, and gives `text` with the line about that council after it.
     */
    beginStage: (conversation: ConversationId, stage: WorkflowStage | undefined, text: string) =>
      beginStage(options, conversation, stage, text),
    admit: (
      input: Admission,
      owner: OwnerPrincipal,
      link?: AdmissionLink,
      kickoffNote?: () => Promise<SendNote>,
    ) => admit(options, input, owner, link, kickoffNote),
    message: (
      key: string,
      content: string,
      whenBusy: 'steer' | 'followUp',
      requestId: string,
      images?: ImageAttachment[],
      note?: SendNote,
    ) => message(options, starts, key, content, whenBusy, requestId, images, note),
    /** The owner's own message, which also ends a push hold once it's in. */
    reply: async (
      key: string,
      content: string,
      whenBusy: 'steer' | 'followUp',
      requestId: string,
      images?: ImageAttachment[],
      note?: SendNote,
    ) => {
      const ticket = await message(
        options,
        starts,
        key,
        content,
        whenBusy,
        requestId,
        images,
        note,
        true,
      );

      await releasePushes(options, await conversationFor(options, key), requestId);

      return ticket;
    },
    handOff: (key: string, content: string, pull: string, requestId: string) =>
      handOff(options, starts, key, content, pull, requestId),
    addTodo: (key: string, subject: string) => addTodo(options, key, subject),
    warmServices: (key: string) => warmServices(options, starts, key),
    /** `shown` is the stage the owner saw waiting, which an approval for another is refused by. */
    approve: (key: string, shown?: string) => approve(options, key, shown),
    stop: (key: string) => stop(options, key),
    compact: (key: string, instructions?: string) => compact(options, key, instructions),
    withdraw: (key: string, id: string) => withdraw(options, key, id),
    sendNow: async (key: string, id: string) =>
      send(await conversationFor(options, key), [id], options.context),
    sendAllNow: async (key: string, ids: string[]) =>
      send(await conversationFor(options, key), ids, options.context),
    setMode: (key: string, mode: WorkflowMode) => setMode(options, key, mode),
    remove: (key: string, runs?: boolean) => remove(options, starts, key, runs),
    moveToProject: (key: string, folder: string) => moveToProject(options, key, folder),
    continueAsChat: (key: string, leave: (tx: Tx) => Promise<void>) =>
      continueAsChat(options, key, leave),
    startStages: (key: string, task: Parameters<typeof startStages>[2]) =>
      startStages(options, key, task),
    link: (key: string, links: ItemLinks) => link(options, key, links),
    rename: (key: string, title: string) => rename(options, key, title),
    codeComment: (key: string, change: CommentChange) => codeComment(options, key, change),
    conversationFor: (key: string) => conversationFor(options, key),
  };
};

export type Engine = ReturnType<typeof createEngine>;
