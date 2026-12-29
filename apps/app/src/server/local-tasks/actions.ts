import { randomUUID } from 'node:crypto';

import type { Context } from '@earendil-works/chord/context';
import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import { apiPath } from '@visor/shared/api/api-paths';
import type { AgentSettings } from '@visor/shared/models/model-options';
import type {
  DeleteLocalTaskInput,
  LocalTask,
  LocalTaskInput,
  StartLocalTaskInput,
} from '@visor/shared/tasks/local-tasks';

import { ownerOf } from '~/server/auth/owner';
import type { OwnerPrincipal } from '~/server/auth/principal';
import { projectDirectories, projectWorkflowOf } from '~/server/chats/projects';
import { requireProject } from '~/server/repositories/repositories';
import type { FeatureContext } from '~/server/runtime/feature-context';
import type { ReadSettings } from '~/server/settings/repository';
import { ticketVm } from '~/server/vm-tickets/place';
import { answerOf } from '~/server/vm-visors/answers';
import type { VmVisors } from '~/server/vm-visors/service';
import { BoardDoc, ItemDoc, ticketId } from '~/server/workflow/documents';
import type { Engine } from '~/server/workflow/engine';
import { workflowStart } from '~/server/workflow/starting';

import { LocalTasksDoc, publicLocalTask, requireLocalRevision } from './documents';

type LocalTaskActionOptions = FeatureContext & {
  engine: () => Engine;
  removeChat: (key: string) => Promise<unknown>;
  readSettings: ReadSettings;
  vmVisors: () => Pick<VmVisors, 'tickets' | 'runsIn' | 'holds' | 'forward'>;
  owner?: OwnerPrincipal;
};

const requireTaskProject = async (options: LocalTaskActionOptions, path: string) =>
  requireProject(
    await projectDirectories(options.harness(), options.root(), options.context),
    path,
  );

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

const exists = async (options: LocalTaskActionOptions, key: string, context: Context) => {
  const harness = options.harness();

  const conversation = ticketId(await harness.snapshot(BoardDoc, options.root().id, context), key);

  return Boolean(conversation && (await harness.snapshot(ItemDoc, conversation, context))?.item);
};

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

const taskWorkflow = async (
  options: LocalTaskActionOptions,
  repository: string | undefined,
  chosen?: string,
) => {
  const settings = await options.readSettings();

  return workflowStart(settings, {
    projectWorkflow:
      chosen ??
      (repository
        ? await projectWorkflowOf(options.harness(), options.root(), options.context, repository)
        : undefined),
  });
};

export type TaskStart = { agent?: AgentSettings; workflow?: string; peer?: true };

export const peerLimits = (start: { peer?: true }) =>
  start.peer ? { guarded: true as const, origin: 'agent' as const } : {};

const admitTask = async (
  options: LocalTaskActionOptions,
  { id, ticketKey, title, body, images, repository }: LocalTask,
  chosen: StartLocalTaskInput['vm'],
  owner: OwnerPrincipal,
  start: TaskStart,
) => {
  const key = ticketKey ?? id;
  const visors = options.vmVisors();

  const { workflow, workflowChoices } = await taskWorkflow(options, repository, start.workflow);

  const vm = repository && (await ticketVm(visors, key, repository, chosen));

  if (vm) {
    return visors.tickets.start(
      {
        vm,
        key,
        summary: title,
        description: body,
        project: repository,
        images,
        workflow,
        agent: start.agent,
        byAgent: start.peer,
      },
      owner,
    );
  }

  return options.engine().admit(
    {
      key,
      source: 'local',
      kind: repository ? 'coding' : 'general',
      runsHere: true,
      summary: title,
      description: body,
      sourceRepo: repository,
      images,
      ...(workflow ? { workflow } : {}),
      workflowChoices,
      ...(start.agent ? { agent: start.agent } : {}),
      ...peerLimits(start),
    },
    owner,
  );
};

const startLocalTask = async (
  options: LocalTaskActionOptions,
  id: string,
  { revision, vm }: StartLocalTaskInput,
  owner: OwnerPrincipal | undefined,
  context: Context,
  start: TaskStart = {},
) => {
  const task = await update(options, id, revision, (task) => ({ ...task }), context);

  if (task.repository) await requireTaskProject(options, task.repository);

  const principal = ownerOf(options, OWNER_REQUIRED, owner);
  const ticket = await admitTask(options, task, vm, principal, start);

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

const removeRun = async (options: LocalTaskActionOptions, key: string, context: Context) => {
  const visors = options.vmVisors();

  if (await exists(options, key, context)) await options.removeChat(key);
  else if (await visors.holds(key)) {
    const request = new Request(`http://visor${apiPath('removeChat', { key })}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });

    await answerOf(await visors.forward(request, key));
  }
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

  await removeRun(options, task.ticketKey ?? id, context);

  await options.root().commit(async (tx) => {
    const local = await tx.doc(LocalTasksDoc, options.root().id);

    requireLocalRevision(local.tasks[id], revision);
    delete local.tasks[id];
  }, context);

  return { deleted: true };
};

const removeConversation = async (options: LocalTaskActionOptions, key: string) => {
  const { harness, root, context } = options;
  const { tasks = {} } = (await harness().snapshot(LocalTasksDoc, root().id, context)) ?? {};
  const task = Object.values(tasks).find(({ id, ticketKey }) => (ticketKey ?? id) === key);

  if (task) await deleteLocalTask(options, task.id, { revision: task.revision }, context);
  else await options.removeChat(key);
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
  removeConversation: (key: string) => removeConversation(options, key),
});

export type LocalTaskActions = ReturnType<typeof createLocalTaskActions>;
