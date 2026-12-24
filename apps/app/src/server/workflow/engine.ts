import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { AgentDoc, configure, InboxDoc } from '@earendil-works/pi-durable';
import type { Conversation, ConversationId, Tx } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { PERMISSION_ALLOW } from '@visor/shared/agents/agent-access';
import type { ItemLinks } from '@visor/shared/chats/chats';
import { RestoredMessageSchema } from '@visor/shared/chats/conversation';
import type { CommentChange, RestoredMessage } from '@visor/shared/chats/conversation';
import {
  acceptsFeedback,
  hasStages,
  isChat,
  isChatKind,
  isGeneralChat,
  requiresRepository,
} from '@visor/shared/chats/ticket';
import type { Stage, Ticket, WorkflowContext } from '@visor/shared/chats/ticket';
import {
  readSendMessage,
  SEND_ENTRY,
  sendEntry,
  withSendNote,
} from '@visor/shared/composer/send-notes';
import type { SendNote } from '@visor/shared/composer/send-notes';
import { suggestedReplies } from '@visor/shared/composer/suggested-replies';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import type { AgentSettings } from '@visor/shared/models/model-options';
import { parseRequest, RequestError } from '@visor/shared/responses';
import { findStage, firstStage, stageNeedsApproval } from '@visor/shared/workflow/workflow-config';
import type {
  WorkflowChoice,
  WorkflowConfig,
  WorkflowOf,
  WorkflowStage,
} from '@visor/shared/workflow/workflow-config';
import type { WorkflowMode } from '@visor/shared/workflow/workflow-policy';

import { isArchived } from '~/server/archive/archive';
import type { OwnerPrincipal } from '~/server/auth/principal';
import { STAGED_TOOLS } from '~/server/chats/scope';
import type { ChatScopes } from '~/server/chats/scope';
import { readMessages, readTicket } from '~/server/conversations/tickets';
import { CouncilDoc } from '~/server/council/documents';
import { removeRunWorktrees } from '~/server/council/worktrees';
import { fitStoredImages } from '~/server/images/oversized';
import { configureModel } from '~/server/models/agent-model';
import type { ManualCompactions } from '~/server/models/compaction/manual';
import { FastDoc } from '~/server/models/fast-mode';
import { providerTraits } from '~/server/models/provider-traits';
import { SplitDoc } from '~/server/orchestration/documents';
import type { StoredRun } from '~/server/orchestration/documents';
import { splitStageNote } from '~/server/orchestration/stages';
import { PlanningSourcesSchema } from '~/server/planning/sources';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { offerTools } from '~/server/runtime/offer-tools';
import { readTranscript } from '~/server/runtime/snapshot/snapshot';
import { projectRuntime, setRuntime } from '~/server/vms/project-runtime';
import type { ItemRuntime } from '~/server/vms/project-runtime';
import type { Workspaces } from '~/server/workspaces/managed';

import { removeArtifacts } from './artifacts';
import { addOwnerTodo } from './checklist';
import { changeAgentComment, noteSentComments } from './code-comments';
import {
  BoardDoc,
  isOwnerMessage,
  ItemDoc,
  releaseHoldTo,
  requireItem,
  textBlocks,
  ticketId,
  TodosDoc,
  userText,
  WORKFLOW_ENTRY,
  WorkspaceDoc,
} from './documents';
import type { StoredItem } from './documents';
import { itemWorkflow } from './item-workflow';
import { relinkTickets } from './linked-tickets';
import { answerAside, askableCommand, openCommand } from './owner-command';
import type { RunCommand } from './owner-command';
import { firstWords, hearWord, readWords } from './owners-word';
import type { SaidBy } from './owners-word';
import { addPull, pullRequestsOf, removePull } from './pulls';
import type { SendNow } from './send-now';
import { createServiceStarts } from './service-starts';
import type { ServiceStarts } from './service-starts';
import {
  ARTIFACT_GUIDANCE,
  kickoffPrompt,
  markDone,
  runKickoffPrompt,
  stageInstructions,
  workflowContext,
} from './transitions';
import type { ReadWorkflows, StageCouncil } from './transitions';

const logger = getLogger(['visor', 'workflow', 'engine']);

type Admission = {
  key: string;
  source: 'jira' | 'local';
  kind: Ticket['kind'];
  summary: string;
  description: string;
  sourceRepo?: string;
  projectChoices?: string[];
  workflow?: string;
  workflowChoices?: WorkflowChoice[];
  runOf?: Ticket['runOf'];
  plan?: string[];
  carry?: string;
  publishes?: true;
  mode?: WorkflowMode;
  images?: ImageAttachment[];
  sendNote?: SendNote;
  workspaceMode?: Ticket['workspaceMode'];
  workspaceRuntime?: Ticket['workspaceRuntime'];
  workspace?: string;
  branch?: string;
  plainFolder?: true;
  agent?: AgentSettings;
  /** A chat that waits for its first message, not answering its description. */
  quiet?: true;
  linkedTicket?: Ticket['linkedTicket'];
  linkedTickets?: Ticket['linkedTickets'];
  pullRequest?: Ticket['pullRequest'];
  linkedPulls?: StoredItem['linkedPulls'];
  origin?: Ticket['origin'];
  planningSources?: StoredItem['planningSources'];
  guarded?: true;
  /** Its first message is text the owner didn't write, so nothing in it is read, comment ids too. */
  literal?: true;
  said?: SaidBy;
  sandboxed?: true;
  vm?: string;
  unattended?: true;
  readOnly?: string[];
};

/** Runs inside the commit that creates a new item, so whatever it records exists only with it. */
export type AdmissionLink = (tx: Tx, key: string) => Promise<void>;

const whereToEdit = (mode: Ticket['workspaceMode'], plainDirectory?: true) => {
  if (plainDirectory) {
    return 'Edit directly in the working directory. It is not a git repository, so there are no worktrees: never call `prepare_workspace`.';
  }

  return mode === 'worktree'
    ? 'Work in your own worktree. If it does not exist yet, call `prepare_workspace` with a short branch name before editing.'
    : 'Edit directly in the working directory unless the owner asks for a worktree; then call `prepare_workspace` with a short branch name.';
};

const SPLIT_GUIDANCE =
  'When the owner asks to start runs for parts of the work, to spin one off, or to split it into runs, propose them by calling `run` with `start`, loaded with tool_search: each run is a conversation of its own, in its own worktree when it has a project, that follows its own workflow and stops after the stage its line says, then reports back here. This chat stays a chat. When work clearly comes apart and they haven\'t asked, end your turn with `ask`, `waiting: false` and a question like "Split this into 3 runs?" instead. Nothing starts until the owner presses Start.';

const splitsHere = (chat: Pick<StoredItem, 'origin' | 'sandboxed' | 'runOf' | 'readOnly'>) =>
  chat.origin !== 'agent' && !chat.sandboxed && !chat.readOnly && !chat.runOf;

const VM_GUIDANCE =
  "Shell commands run in a Linux VM that sees the working directory at the same path. Run git, gh and jira in separate shell calls, which Visor runs on the owner's computer, in code mode too. Packages installed on that computer may not run in the VM: before you reinstall them in the working directory, offer to work in a worktree, which gets its own.";

type InstructedChat = Pick<
  StoredItem,
  | 'workspaceMode'
  | 'plainFolder'
  | 'workspaceRuntime'
  | 'vm'
  | 'origin'
  | 'sandboxed'
  | 'runOf'
  | 'readOnly'
>;

export const chatInstructions = (chat: InstructedChat) =>
  [
    'This is an open conversation with the owner, without workflow stages. Never call `stage`.',
    whereToEdit(chat.workspaceMode, chat.plainFolder),
    chat.workspaceRuntime === 'vm' && chat.vm && VM_GUIDANCE,
    !chat.plainFolder &&
      'Create worktrees only with `prepare_workspace`, not with git or `visor` yourself, so the owner sees their diff in the app. Manage their services as its report says.',
    'When the work concerns a Jira ticket, call `link` with kind `ticket` and its key as `target`. After you open a pull request, call `link` with kind `pull_request` and its URL as `target`, and use kind `url` or `container` for other URLs or Docker names. The owner sees these links beside the conversation.',
    ARTIFACT_GUIDANCE,
    splitsHere(chat) && SPLIT_GUIDANCE,
  ]
    .filter(Boolean)
    .join('\n');

const generalInstructions = (chat: Parameters<typeof splitsHere>[0]) =>
  [
    "This is an open conversation with the owner, without workflow stages. It isn't in a project: you work in your own directory, not in the owner's repositories.",
    'When the owner wants changes to a repository, suggest moving this chat into that project, where the development tools are.',
    ARTIFACT_GUIDANCE,
    splitsHere(chat) && SPLIT_GUIDANCE,
  ]
    .filter(Boolean)
    .join('\n');

const generalScope = (scopes: ChatScopes, origin: Admission['origin']) =>
  origin === 'voice' ? scopes.voice : scopes.general;

const admissionInstructions = (input: Admission) => {
  if (isGeneralChat(input)) return { instructions: generalInstructions(input) };

  return isChat(input) ? { instructions: chatInstructions(input) } : {};
};

const userContent = async (text: string, images: ImageAttachment[] = []) =>
  images.length
    ? fitStoredImages([
        ...textBlocks(text),
        ...images.map((image) => ({ type: 'image' as const, ...image })),
      ])
    : text;

type EngineOptions = FeatureContext & {
  sendNow: Pick<SendNow, 'send'>;
  compactions: Pick<ManualCompactions, 'compact'>;
  runCommand: RunCommand;
  workspaces: () => Workspaces;
  agentDefaults: (requested?: AgentSettings) => Promise<AgentSettings>;
  defaultMode: () => Promise<WorkflowMode>;
  workflows: ReadWorkflows;
  releaseRemote: (
    origin: string,
    runs: readonly StoredRun[],
    remove?: boolean,
  ) => Promise<string[]>;
  chatWorkspace: () => Promise<string>;
  scopes: ChatScopes;
  stageCouncil?: StageCouncil;
};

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
      content: await userContent(note ? withSendNote(content, note) : content, images),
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
      content: await userContent(content, images),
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
  said: _said,
  planningSources: references,
  ...fields
}: Admission) => {
  const planningSources =
    references === undefined ? undefined : parseRequest(PlanningSourcesSchema, references);

  return {
    ...fields,
    ...(sourceRepo ? { sourceRepo } : {}),
    ...(workflow ? { workflow } : {}),
    ...(plan ? { stagePlan: [...plan], stageOutline: [...plan] } : {}),
    ...(planningSources ? { planningSources } : {}),
  };
};

const runtimeOf = async (
  options: EngineOptions,
  { workspaceRuntime, sandboxed, sourceRepo, workspace, vm }: Admission,
): Promise<ItemRuntime> =>
  workspaceRuntime || sandboxed || !sourceRepo
    ? { workspaceRuntime: workspaceRuntime ?? 'host', ...(vm ? { vm } : {}) }
    : projectRuntime(options.harness(), options.root(), options.context, sourceRepo, workspace);

const newItem = (
  input: Admission,
  fields: ReturnType<typeof admissionFields> & ItemRuntime,
  conversationId: ConversationId,
  owner: { principal: OwnerPrincipal; stage: Stage },
  mode: WorkflowMode,
) => {
  const now = new Date().toISOString();

  const item: StoredItem = {
    ...fields,
    conversationId,
    owner: owner.principal,
    mode,
    status: 'running',
    // Chats have no stages, but every item names one: where staged work would start.
    stage: owner.stage,
    results: [],
    createdAt: now,
    updatedAt: now,
    ...firstWords(input.key, input.said),
  };

  if (isChat(input) && !input.literal) noteSentComments(item, input.description);

  return item;
};

const createItem = async (
  options: EngineOptions,
  root: Conversation,
  input: Admission,
  owner: { principal: OwnerPrincipal; stage: Stage },
  link?: AdmissionLink,
) => {
  const runtime = await runtimeOf(options, input);
  const fields = { ...admissionFields(input), ...runtime };
  const agent = await options.agentDefaults(input.agent);
  const mode = input.mode ?? (await options.defaultMode());
  const general = isGeneralChat(input);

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

    await configureModel(tx, conversation.id, {
      model: { provider: agent.provider, modelId: agent.modelId },
      thinkingLevel: agent.thinkingLevel,
      cwd,
      ...(general ? generalScope(options.scopes, input.origin) : options.scopes.work),
      ...admissionInstructions({ ...input, ...runtime }),
    });

    if (!isChat(input)) await offerTools(tx, conversation.id, STAGED_TOOLS);

    if (agent.fast) (await tx.doc(FastDoc, conversation.id)).on = true;

    (await tx.doc(ItemDoc, conversation.id)).item = newItem(
      input,
      fields,
      conversation.id,
      owner,
      mode,
    );
    board.tickets[input.key] = conversation.id;

    return conversation.id;
  }, options.context);
};

const kickoff = async (
  options: EngineOptions,
  conversation: Conversation,
  input: Admission,
  workflow: WorkflowConfig,
  first: Stage,
  kickoffNote?: () => Promise<SendNote>,
) => {
  const { id } = conversation;
  const { kind } = input;

  if (isChatKind(kind)) {
    if (!input.quiet) {
      await send(
        options,
        conversation,
        input.description,
        `kickoff:${id}`,
        'followUp',
        input.images,
        kickoffNote ? await kickoffNote() : input.sendNote,
      );
    }
  } else {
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
  }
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
  ) {
    return harness.commit((tx) => readTicket(tx, existing, workflowOf), context);
  }

  if (requiresRepository(input) && !input.sourceRepo) {
    throw new RequestError('unavailable', 'Choose a project before starting a coding task.');
  }

  const first = input.plan?.[0] ?? firstStage(workflow).id;
  const id = await createItem(options, root, input, { principal: owner, stage: first }, link);
  const conversation = await harness.conversation(id, context);

  if (!conversation) throw new Error('The new ticket conversation is missing.');

  await kickoff(options, conversation, input, workflow, first, kickoffNote);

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

const servicesDown = async (
  options: EngineOptions,
  id: ConversationId,
  item: Pick<Ticket, 'services' | 'workspace'>,
) => {
  if (item.services !== undefined || !item.workspace) return false;

  const doc = await options.harness().snapshot(WorkspaceDoc, id, options.context);

  return Boolean(doc?.services?.length);
};

const warmServices = async (options: EngineOptions, starts: ServiceStarts, key: string) => {
  const conversation = await conversationFor(options, key);
  const item = (await options.harness().snapshot(ItemDoc, conversation.id, options.context))?.item;

  if (!item || !['running', 'blocked'].includes(item.status)) return;

  if (!(await servicesDown(options, conversation.id, item))) return;

  if (await isArchived(options.harness(), options.root().id, key, options.context)) return;

  starts.start(conversation.id);
};

const updateItem = (
  { context }: EngineOptions,
  conversation: Conversation,
  change: (item: StoredItem, tx: Tx) => Promise<void> | void,
) =>
  conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    await change(item, tx);
    item.updatedAt = new Date().toISOString();

    return {
      status: item.status,
      stage: item.stage,
      services: item.services,
      workspace: item.workspace,
    };
  }, context);

const messageConversation = async (
  options: EngineOptions,
  starts: ServiceStarts,
  conversation: Conversation,
  content: string,
  whenBusy: 'steer' | 'followUp',
  requestId: string,
  images?: ImageAttachment[],
  note?: SendNote,
  said?: SaidBy,
) => {
  let running = false;

  const ticket = await updateItem(options, conversation, async (item, tx) => {
    if (['blocked', 'stopped'].includes(item.status)) {
      item.status = 'running';
      delete item.blocker;
    }

    // The stored status: an idle running item shows as waiting, and a reply resumes it too.
    running = item.status === 'running';
    noteSentComments(item, content);

    // Marked before it goes in, so the agent never reads the owner's words before they count.
    if (!(await tx.submissionByRequest(conversation.id, requestId))) {
      await hearWord(tx, item, requestId, said);
    }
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
  said?: SaidBy,
) =>
  messageConversation(
    options,
    starts,
    await conversationFor(options, key),
    content,
    whenBusy,
    requestId,
    images,
    note,
    said,
  );

const answerPermission = async (
  options: EngineOptions,
  conversation: Conversation,
  content: string,
) => {
  const existing = (await options.harness().snapshot(ItemDoc, conversation.id, options.context))
    ?.item;

  if (!existing?.permission) return undefined;

  const asked = await conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);
    const { permission } = item;

    if (!permission) return undefined;

    delete item.permission;

    const { messages } = await readTranscript(tx, conversation.id);

    return openCommand(messages) === permission.command
      ? { command: permission.command, cwd: item.workspace ?? item.sourceRepo }
      : undefined;
  }, options.context);

  if (!asked) return undefined;

  return answerAside(asked.command, content.trim() === PERMISSION_ALLOW, async () =>
    options.runCommand(askableCommand(asked.command), asked.cwd ?? (await options.chatWorkspace())),
  );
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
  options: EngineOptions,
  conversation: Conversation,
  requestId: string,
) => {
  const existing = (await options.harness().snapshot(ItemDoc, conversation.id, options.context))
    ?.item;

  if (!existing?.pushHold) return;

  await conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    if (!item.pushHold) return;

    item.releasedHold = { ...item.pushHold, requestId };
    delete item.pushHold;
  }, options.context);
};

// The instruction goes in before the item runs again, under a request for this approval, so a
// retry after a failure between them sends it once.
const approve = async (options: EngineOptions, key: string, shown?: string) => {
  const conversation = await conversationFor(options, key);
  const item = (await options.harness().snapshot(ItemDoc, conversation.id, options.context))?.item;

  if (item?.status !== 'approval') {
    throw new RequestError('stale', 'This ticket is not waiting for approval.');
  }

  if (shown !== undefined && shown !== item.stage) {
    throw new RequestError('stale', 'This ticket has moved on to another stage.');
  }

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
          model: [{ role: 'user', content: input.content, timestamp: Date.now() }],
        },
      },
      options.context,
    );
  }
};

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

  await options.compactions.compact(conversation, instructions, options.context);
};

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

    if (!item || !isOwnerMessage(item)) {
      throw new RequestError('stale', 'Visor has already read that message.');
    }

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

const releaseRuns = async (
  options: EngineOptions,
  key: string,
  conversation: Conversation,
  remove = false,
) => {
  const split = await options.harness().snapshot(SplitDoc, conversation.id, options.context);
  const stayed = await options.releaseRemote(key, split?.runs ?? [], remove);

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

  if (split?.runs.length || split?.proposal) {
    await conversation.commit(async (tx) => {
      const stored = await tx.doc(SplitDoc, conversation.id);

      stored.runs = [];
      delete stored.proposal;
    }, options.context);
  }

  return stayed;
};

const removeCouncilWorktrees = async (options: EngineOptions, conversation: Conversation) => {
  const council = await options.harness().snapshot(CouncilDoc, conversation.id, options.context);

  for (const run of council?.runs ?? []) await removeRunWorktrees(run);
};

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

const moveToProject = async (options: EngineOptions, key: string, directory: string) => {
  const [conversation, workflowOf, runtime] = await Promise.all([
    conversationFor(options, key),
    options.workflows(),
    projectRuntime(options.harness(), options.root(), options.context, directory),
  ]);

  return conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    if (!isChat(item) || item.sourceRepo) {
      throw new RequestError('stale', 'Only a chat outside a project can move into one.');
    }

    item.sourceRepo = directory;
    item.workspaceMode = 'folder';
    setRuntime(item, runtime);
    item.updatedAt = new Date().toISOString();
    await configure(tx, conversation.id, {
      cwd: directory,
      instructions: chatInstructions(item),
      ...options.scopes.work,
    });

    return readTicket(tx, conversation.id, workflowOf);
  }, options.context);
};

const finish = async (options: EngineOptions, key: string) => {
  const conversation = await conversationFor(options, key);
  const item = (await options.harness().snapshot(ItemDoc, conversation.id, options.context))?.item;

  if (!item || !hasStages(item) || item.status === 'completed') {
    throw new RequestError('stale', 'This work has no stages left to finish.');
  }

  await conversation.abort(options.context, { background: true });
  await releaseRuns(options, key, conversation);

  const workflowOf = await options.workflows();

  return update(options, conversation, (current) => {
    if (!hasStages(current) || current.status === 'completed') {
      throw new RequestError('stale', 'This work has no stages left to finish.');
    }

    delete current.runsWaiting;
    delete current.runs;
    markDone(current, new Date().toISOString(), itemWorkflow(workflowOf, current));
  });
};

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

    if (isChat(item)) throw new RequestError('stale', 'This is already a chat.');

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

    await configure(
      tx,
      conversation.id,
      isGeneralChat(item)
        ? {
            instructions: generalInstructions(item),
            cwd: chatWorkspace,
            ...options.scopes.general,
          }
        : {
            instructions: chatInstructions(item),
          },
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
  const words = await readWords(tx, item);

  item.workspaceRuntime = workspace.workspace
    ? (workspace.mode ?? 'host')
    : (task.workspaceRuntime ?? item.workspaceRuntime ?? 'host');
  item.kind = item.sourceRepo ? 'coding' : 'general';
  item.summary = task.summary;
  item.description = task.description;
  item.status = 'running';
  item.stage = stage;
  item.results = [];
  delete item.stagePlan;
  delete item.stageOutline;
  delete item.lane;
  words.spend();

  if (task.workflow) item.workflow = task.workflow;
  else delete item.workflow;

  item.updatedAt = new Date().toISOString();
  delete item.blocker;
  delete item.workspaceMode;
  delete item.guarded;

  return item.kind;
};

type StagesTask = {
  summary: string;
  description: string;
  repository?: string;
  images?: ImageAttachment[];
  workspaceRuntime?: Ticket['workspaceRuntime'];
  workflow?: string;
  workflowChoices?: WorkflowChoice[];
};

const stageChatItem = (
  options: EngineOptions,
  conversation: Conversation,
  task: StagesTask,
  workflowOf: WorkflowOf,
  first: Stage,
) =>
  conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    if (!isChat(item)) {
      throw new RequestError('stale', 'This chat has already started its stages.');
    }

    if (item.sourceRepo !== task.repository) {
      throw new RequestError(
        'invalid-request',
        "Set the card's repository to the chat's before starting it.",
      );
    }

    const general = isGeneralChat(item);
    const staged = await stageChat(tx, conversation.id, item, task, first);

    await configure(tx, conversation.id, {
      instructions: null,
      ...(general ? options.scopes.work : {}),
    });
    await offerTools(tx, conversation.id, STAGED_TOOLS);

    return { ticket: await readTicket(tx, conversation.id, workflowOf), kind: staged };
  }, options.context);

const startStages = async (options: EngineOptions, key: string, task: StagesTask) => {
  const conversation = await conversationFor(options, key);
  const workflowOf = await options.workflows();
  const workflow = workflowOf(task.workflow);
  const first = firstStage(workflow).id;

  const { ticket, kind } = await stageChatItem(options, conversation, task, workflowOf, first);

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

    if (links.guidedReview) addPull(item, { ...links.guidedReview, guidedReview: true });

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

const dismissReplies = async (options: EngineOptions, key: string, offer: string) => {
  const conversation = await conversationFor(options, key);
  const workflowOf = await options.workflows();

  return conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    if (suggestedReplies(await readMessages(tx, conversation.id))?.id !== offer) {
      throw new RequestError('stale', 'Those suggested replies are gone.');
    }

    item.dismissedReplies = offer;

    return readTicket(tx, conversation.id, workflowOf);
  }, options.context);
};

const rename = async (options: EngineOptions, key: string, title: string) => {
  const conversation = await conversationFor(options, key);
  const workflowOf = await options.workflows();

  return conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    if (!isChat(item)) throw new RequestError('stale', 'Only a chat can be renamed.');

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

const reply = async (
  options: EngineOptions,
  starts: ServiceStarts,
  key: string,
  content: string,
  whenBusy: 'steer' | 'followUp',
  requestId: string,
  images?: ImageAttachment[],
  note?: SendNote,
) => {
  const conversation = await conversationFor(options, key);
  const aside = await answerPermission(options, conversation, content);

  await messageConversation(
    options,
    starts,
    conversation,
    content,
    whenBusy,
    requestId,
    images,
    aside ? { ...note, asides: [...(note?.asides ?? []), aside] } : note,
    'owner',
  );

  await releasePushes(options, conversation, requestId);
};

export const createEngine = (options: EngineOptions) => {
  const { send } = options.sendNow;

  const starts = createServiceStarts((id) =>
    options.workspaces().startServices(id, BACKGROUND_CONTEXT),
  );

  return {
    workflows: options.workflows,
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
      said?: SaidBy,
    ) => message(options, starts, key, content, whenBusy, requestId, images, note, said),
    reply: (
      key: string,
      content: string,
      whenBusy: 'steer' | 'followUp',
      requestId: string,
      images?: ImageAttachment[],
      note?: SendNote,
    ) => reply(options, starts, key, content, whenBusy, requestId, images, note),
    handOff: (key: string, content: string, pull: string, requestId: string) =>
      handOff(options, starts, key, content, pull, requestId),
    addTodo: (key: string, subject: string) => addTodo(options, key, subject),
    warmServices: (key: string) => warmServices(options, starts, key),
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
    moveToProject: (key: string, directory: string) => moveToProject(options, key, directory),
    continueAsChat: (key: string, leave: (tx: Tx) => Promise<void>) =>
      continueAsChat(options, key, leave),
    finish: (key: string) => finish(options, key),
    startStages: (key: string, task: StagesTask) => startStages(options, key, task),
    link: (key: string, links: ItemLinks) => link(options, key, links),
    rename: (key: string, title: string) => rename(options, key, title),
    codeComment: (key: string, change: CommentChange) => codeComment(options, key, change),
    dismissReplies: (key: string, offer: string) => dismissReplies(options, key, offer),
    conversationFor: (key: string) => conversationFor(options, key),
  };
};

export type Engine = ReturnType<typeof createEngine>;
