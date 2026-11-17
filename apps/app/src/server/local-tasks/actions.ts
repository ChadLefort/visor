import { randomUUID } from 'node:crypto';

import type { Context } from '@earendil-works/chord/context';
import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import { WorkflowControlError } from '@visor/shared/responses';
import type {
  DeleteLocalTaskInput,
  EditLocalTaskInput,
  LocalTaskInput,
  StartLocalTaskInput,
} from '@visor/shared/tasks/local-tasks';
import type { AgentSettings } from '@visor/shared/types';

import { ownerOf } from '@/server/auth/owner';
import type { OwnerPrincipal } from '@/server/auth/principal';
import { projectFolders, projectWorkflowOf } from '@/server/chats/projects';
import { requireProject } from '@/server/repositories/repositories';
import type { FeatureContext } from '@/server/runtime/feature-context';
import type { ReadSettings } from '@/server/settings/repository';
import { BoardDoc, ItemDoc, ticketId } from '@/server/workflow/documents';
import type { Engine } from '@/server/workflow/engine';
import { workflowStart } from '@/server/workflow/starting';

import { LocalTasksDoc, publicLocalTask, requireLocalRevision } from './documents';

type LocalTaskActionOptions = FeatureContext & {
  engine: () => Engine;
  readSettings: ReadSettings;
  owner?: OwnerPrincipal;
};

const requireTaskProject = async (options: LocalTaskActionOptions, path: string) =>
  requireProject(await projectFolders(options.harness(), options.root(), options.context), path);

const OWNER_REQUIRED = 'Sign in to manage tasks.';

const update = async <T>(
  options: LocalTaskActionOptions,
  id: string,
  revision: number,
  change: (task: ReturnType<typeof requireLocalRevision>) => T,
  context: Context,
) =>
  options.root().commit(async (tx) => {
    const task = requireLocalRevision(
      (await tx.doc(LocalTasksDoc, options.root().id)).tasks[id],
      revision,
    );

    return change(task);
  }, context);

// Whether an item runs under this key, such as a started task or the chat a card came from.
const exists = async (options: LocalTaskActionOptions, key: string, context: Context) => {
  const harness = options.harness();

  const conversation = ticketId(await harness.snapshot(BoardDoc, options.root().id, context), key);

  return Boolean(conversation && (await harness.snapshot(ItemDoc, conversation, context))?.item);
};

// A card from a chat runs under the chat's key once started.
const ticketKeyOf = async (options: LocalTaskActionOptions, id: string, context: Context) =>
  (await options.harness().snapshot(LocalTasksDoc, options.root().id, context))?.tasks[id]
    ?.ticketKey ?? id;

const started = async (options: LocalTaskActionOptions, id: string, context: Context) =>
  exists(options, await ticketKeyOf(options, id, context), context);

/** Adds a card inside a commit that may change other documents too. */
export const addLocalTask = async (
  tx: Tx,
  root: ConversationId,
  input: LocalTaskInput,
  owner: OwnerPrincipal,
  chat?: string,
) => {
  const { tasks } = await tx.doc(LocalTasksDoc, root);
  // A chat has one card, however often it's added.
  const existing = chat && Object.values(tasks).find((task) => task.chat === chat);

  if (existing) return publicLocalTask(existing);

  const now = new Date().toISOString();

  const task = {
    ...input,
    ...(chat ? { chat } : {}),
    id: `task-${randomUUID()}`,
    revision: 0,
    owner: { ...owner },
    createdAt: now,
    updatedAt: now,
  };

  tasks[task.id] = task;

  return publicLocalTask(task);
};

const createLocalTask = async (
  options: LocalTaskActionOptions,
  input: LocalTaskInput,
  owner: OwnerPrincipal | undefined,
  context: Context,
  chat?: string,
) => {
  const principal = ownerOf(options, OWNER_REQUIRED, owner);

  if (input.repository) await requireTaskProject(options, input.repository);

  return options
    .root()
    .commit((tx) => addLocalTask(tx, options.root().id, input, principal, chat), context);
};

const editLocalTask = async (
  options: LocalTaskActionOptions,
  id: string,
  { revision, ...input }: EditLocalTaskInput,
  context: Context,
) => {
  if (input.repository) await requireTaskProject(options, input.repository);

  if (await started(options, id, context))
    throw new WorkflowControlError('stale', 'Started tasks are changed from their conversation.');

  return update(
    options,
    id,
    revision,
    (task) => {
      if (!input.repository) delete task.repository;

      if (!input.images) delete task.images;

      Object.assign(task, input, {
        revision: revision + 1,
        updatedAt: new Date().toISOString(),
      });

      return publicLocalTask(task);
    },
    context,
  );
};

// A task follows the workflow chosen for it, else its project's; one without a project follows the
// default.
const taskWorkflow = async (
  options: LocalTaskActionOptions,
  repository: string | undefined,
  chosen?: string,
) => {
  const settings = await options.readSettings();

  return workflowStart(settings, {
    // The default's id, which no workflow stores, is the default itself.
    projectWorkflow:
      chosen ??
      (repository
        ? await projectWorkflowOf(options.harness(), options.root(), options.context, repository)
        : undefined),
  });
};

/**
 * What a task starts with beyond its card: the model and workflow chosen for it, and `peer` when
 * another linked instance asked for it, which runs it with the limits that instance's runs have.
 */
export type TaskStart = { agent?: AgentSettings; workflow?: string; peer?: true };

/** The limits work another linked instance asked for runs under, as its split's runs do. */
export const peerLimits = (start: { peer?: true }) =>
  start.peer ? { guarded: true as const, origin: 'agent' as const } : {};

const startLocalTask = async (
  options: LocalTaskActionOptions,
  id: string,
  { revision, workspaceRuntime = 'host' }: StartLocalTaskInput,
  owner: OwnerPrincipal | undefined,
  context: Context,
  start: TaskStart = {},
) => {
  const task = await update(options, id, revision, (task) => ({ ...task }), context);

  if (task.repository) await requireTaskProject(options, task.repository);

  const principal = ownerOf(options, OWNER_REQUIRED, owner);
  const workflow = await taskWorkflow(options, task.repository, start.workflow);

  // The conversation carries on: a card from a chat runs its stages in that chat. A card whose
  // chat is gone starts a conversation of its own, and starting again gives the run already going.
  const ticket =
    task.chat && !task.ticketKey && (await exists(options, task.chat, context))
      ? await options.engine().startStages(task.chat, {
          workspaceRuntime,
          summary: task.title,
          description: task.body,
          repository: task.repository,
          images: task.images,
          ...workflow,
        })
      : await options.engine().admit(
          {
            key: task.ticketKey ?? id,
            source: 'local',
            kind: task.repository ? 'coding' : 'general',
            workspaceRuntime,
            summary: task.title,
            description: task.body,
            sourceRepo: task.repository,
            images: task.images,
            ...workflow,
            ...(start.agent ? { agent: start.agent } : {}),
            ...peerLimits(start),
          },
          principal,
        );

  // The run has started, so it's recorded even if the card changed meanwhile.
  await options.root().commit(async (tx) => {
    const stored = (await tx.doc(LocalTasksDoc, options.root().id)).tasks[id];

    if (!stored) return;

    stored.ticketKey = ticket.key;
    stored.revision++;
    stored.updatedAt = new Date().toISOString();
  }, context);

  return ticket;
};

const deleteLocalTask = async (
  options: LocalTaskActionOptions,
  id: string,
  { revision }: DeleteLocalTaskInput,
  context: Context,
) => {
  const task = requireLocalRevision(
    (await options.harness().snapshot(LocalTasksDoc, options.root().id, context))?.tasks[id],
    revision,
  );

  const key = task.ticketKey ?? id;

  // The conversation goes first, so a failure leaves the card to delete again.
  if (await exists(options, key, context)) await options.engine().remove(key);

  await options.root().commit(async (tx) => {
    const local = await tx.doc(LocalTasksDoc, options.root().id);

    requireLocalRevision(local.tasks[id], revision);
    delete local.tasks[id];
  }, context);

  return { deleted: true };
};

export const createLocalTaskActions = (options: LocalTaskActionOptions) => ({
  createLocalTask: (input: LocalTaskInput, owner?: OwnerPrincipal, context = options.context) =>
    createLocalTask(options, input, owner, context),
  addChatCard: (
    chat: string,
    input: LocalTaskInput,
    owner?: OwnerPrincipal,
    context = options.context,
  ) => createLocalTask(options, input, owner, context, chat),
  editLocalTask: (id: string, input: EditLocalTaskInput, context = options.context) =>
    editLocalTask(options, id, input, context),
  startLocalTask: (
    id: string,
    input: StartLocalTaskInput,
    owner?: OwnerPrincipal,
    context = options.context,
    start?: TaskStart,
  ) => startLocalTask(options, id, input, owner, context, start),
  deleteLocalTask: (id: string, input: DeleteLocalTaskInput, context = options.context) =>
    deleteLocalTask(options, id, input, context),
});

export type LocalTaskActions = ReturnType<typeof createLocalTaskActions>;
