import { randomUUID } from 'node:crypto';

import type { Context } from '@earendil-works/chord/context';
import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import type {
  DeleteLocalTaskInput,
  LocalTaskInput,
  StartLocalTaskInput,
} from '@visor/shared/tasks/local-tasks';
import type { AgentSettings } from '@visor/shared/types';

import { ownerOf } from '~/server/auth/owner';
import type { OwnerPrincipal } from '~/server/auth/principal';
import { projectFolders, projectWorkflowOf } from '~/server/chats/projects';
import { requireProject } from '~/server/repositories/repositories';
import type { FeatureContext } from '~/server/runtime/feature-context';
import type { ReadSettings } from '~/server/settings/repository';
import { BoardDoc, ItemDoc, ticketId } from '~/server/workflow/documents';
import type { Engine } from '~/server/workflow/engine';
import { workflowStart } from '~/server/workflow/starting';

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

// Whether an item runs under this key, as a started task does.
const exists = async (options: LocalTaskActionOptions, key: string, context: Context) => {
  const harness = options.harness();

  const conversation = ticketId(await harness.snapshot(BoardDoc, options.root().id, context), key);

  return Boolean(conversation && (await harness.snapshot(ItemDoc, conversation, context))?.item);
};

/** Adds a task inside a commit that may change other documents too. */
export const addLocalTask = async (
  tx: Tx,
  root: ConversationId,
  input: LocalTaskInput,
  owner: OwnerPrincipal,
) => {
  const { tasks } = await tx.doc(LocalTasksDoc, root);
  const now = new Date().toISOString();

  const task = {
    ...input,
    id: `task-${randomUUID()}`,
    revision: 0,
    owner: { ...owner },
    createdAt: now,
    updatedAt: now,
  };

  tasks[task.id] = task;

  return publicLocalTask(task);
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
 * What a task starts with beyond itself: the model and workflow chosen for it, and `peer` when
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

  // Starting again gives the run already going.
  const ticket = await options.engine().admit(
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

  // The run has started, so it's recorded even if the task changed meanwhile.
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

  // The conversation goes first, so a failure leaves the task to delete again.
  if (await exists(options, key, context)) await options.engine().remove(key);

  await options.root().commit(async (tx) => {
    const local = await tx.doc(LocalTasksDoc, options.root().id);

    requireLocalRevision(local.tasks[id], revision);
    delete local.tasks[id];
  }, context);

  return { deleted: true };
};

export const createLocalTaskActions = (options: LocalTaskActionOptions) => ({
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
