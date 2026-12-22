import { BACKGROUND_CONTEXT, withAbortSignal } from '@earendil-works/chord/context';
import { configure } from '@earendil-works/pi-durable';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import type { ConversationSnapshot, RepositoryInput } from '@visor/shared/chats/conversation';
import { isChat, requiresRepository } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { RequestError } from '@visor/shared/responses';

import { projectDirectories } from '~/server/chats/projects';
import { requireProject } from '~/server/repositories/repositories';
import { requireVmHolds } from '~/server/vms/holds';
import { followProject, projectRuntime, setRuntime } from '~/server/vms/project-runtime';
import { ItemDoc, WorkspaceDoc } from '~/server/workflow/documents';
import { chatInstructions } from '~/server/workflow/engine';
import type { Engine } from '~/server/workflow/engine';
import type { Workspaces } from '~/server/workspaces/managed';

const context = BACKGROUND_CONTEXT;

type WorkspaceActionDependencies = {
  harness: Harness;
  root: Conversation;
  engine: Engine;
  workspaces: Pick<Workspaces, 'phone'>;
};

type SnapshotOptions = { imageRefs?: boolean };

type SnapshotReader = (key: string, options?: SnapshotOptions) => Promise<ConversationSnapshot>;

const setWorkspaceRuntime = async (
  { harness, engine }: WorkspaceActionDependencies,
  snapshot: SnapshotReader,
  key: string,
  mode: NonNullable<Ticket['workspaceRuntime']>,
  vm: string | undefined,
  options?: SnapshotOptions,
) => {
  const conversation = await engine.conversationFor(key);

  await harness.commit(async (tx) => {
    const { item } = await tx.doc(ItemDoc, conversation.id);

    if (!item || !isChat(item)) {
      throw new RequestError('invalid-request', 'Only chats can change their workspace runtime.');
    }

    if (item.sandboxed) {
      throw new RequestError(
        'invalid-request',
        "A sandboxed chat runs in its cron's VM, so it has no workspace runtime to change.",
      );
    }

    const workspace = await tx.doc(WorkspaceDoc, conversation.id);

    if (item.workspace || workspace.workspace) {
      throw new RequestError('stale', 'The worktree runtime is already fixed.');
    }

    const chosen = mode === 'vm' ? vm : undefined;

    if (chosen && item.sourceRepo) requireVmHolds(chosen, item.sourceRepo);

    setRuntime(item, { workspaceRuntime: mode, ...(chosen ? { vm: chosen } : {}) });
    item.updatedAt = new Date().toISOString();

    if (item.sourceRepo) {
      await configure(tx, conversation.id, { instructions: chatInstructions(item) });
    }
  }, context);

  return snapshot(key, options);
};

// A coding item can switch repositories until its worktree exists.
const setRepository = async (
  { harness, root, engine }: WorkspaceActionDependencies,
  snapshot: SnapshotReader,
  key: string,
  input: RepositoryInput,
  options?: SnapshotOptions,
) => {
  const path = requireProject(await projectDirectories(harness, root, context), input.path);
  const conversation = await engine.conversationFor(key);
  const before = (await harness.snapshot(ItemDoc, conversation.id, context))?.item?.sourceRepo;
  const runtime = (project: string) => projectRuntime(harness, root, context, project);
  const [from, to] = await Promise.all([before && runtime(before), runtime(path)]);

  await harness.commit(async (tx) => {
    const { item } = await tx.doc(ItemDoc, conversation.id);

    if (!item || !requiresRepository(item)) {
      throw new RequestError('invalid-request', 'Only coding tasks use a repository.');
    }

    if (item.workspace) {
      throw new RequestError(
        'stale',
        'The worktree already exists, so the repository can no longer change.',
      );
    }

    item.sourceRepo = path;

    if (from) followProject(item, from, to);

    await configure(tx, conversation.id, { cwd: path });
  }, context);

  return snapshot(key, options);
};

export const createWorkspaceActions = (
  core: WorkspaceActionDependencies,
  snapshot: SnapshotReader,
) => ({
  setWorkspaceRuntime: (
    key: string,
    mode: NonNullable<Ticket['workspaceRuntime']>,
    vm?: string,
    options?: SnapshotOptions,
  ) => setWorkspaceRuntime(core, snapshot, key, mode, vm, options),
  phone: async (key: string, service: string, signal: AbortSignal, options?: SnapshotOptions) => {
    const conversation = await core.engine.conversationFor(key);

    await core.workspaces.phone(conversation.id, service, withAbortSignal(signal, context));

    return snapshot(key, options);
  },
  setRepository: (key: string, input: RepositoryInput, options?: SnapshotOptions) =>
    setRepository(core, snapshot, key, input, options),
});
