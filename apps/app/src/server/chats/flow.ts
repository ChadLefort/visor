import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import type { ItemLinks } from '@visor/shared/chats';
import type { MoveToProjectInput } from '@visor/shared/conversation';
import { WorkflowControlError } from '@visor/shared/responses';
import { isChat } from '@visor/shared/types';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { noteOwnerLinks } from '@/server/chats/links';
import { type ProjectActions } from '@/server/chats/projects';
import { readTicketState } from '@/server/conversations/tickets';
import { type LocalTaskActions } from '@/server/local-tasks/actions';
import { LocalTasksDoc, parseLocalTask } from '@/server/local-tasks/documents';
import { type Engine } from '@/server/workflow/engine';

const context = BACKGROUND_CONTEXT;

type FlowDependencies = {
  harness: Harness;
  root: Conversation;
  engine: Engine;
  options: { owner?: OwnerPrincipal };
};

const addChatToBoard = async (
  { harness, engine }: Pick<FlowDependencies, 'harness' | 'engine'>,
  localTasks: LocalTaskActions,
  key: string,
  owner?: OwnerPrincipal,
) => {
  const conversation = await engine.conversationFor(key);
  const chat = await harness.commit((tx) => readTicketState(tx, conversation.id), context);

  if (!isChat(chat))
    throw new WorkflowControlError('invalid-request', 'Only a chat can be added to the board.');

  return localTasks.addChatCard(
    key,
    parseLocalTask({
      title: chat.summary,
      body: chat.description,
      repository: chat.repository,
      planning: 'backlog',
    }),
    owner,
  );
};

// The moves between Chat, Projects, the Board and Development. Each keeps its conversation.
export const createFlowActions = (
  { harness, root, engine, options }: FlowDependencies,
  projects: ProjectActions,
  localTasks: LocalTaskActions,
) => ({
  moveToProject: async (key: string, { folder }: MoveToProjectInput) => {
    if (!(await projects.readProjects()).some((project) => project.path === folder))
      throw new WorkflowControlError('invalid-request', 'Choose one of your projects.');

    return engine.moveToProject(key, folder);
  },
  addChatToBoard: (key: string, owner = options.owner) =>
    addChatToBoard({ harness, engine }, localTasks, key, owner),
  // The owner's links reach a chat's agent as they would its first message.
  link: async (key: string, links: ItemLinks) => {
    const ticket = await engine.link(key, links);

    if (isChat(ticket)) await noteOwnerLinks(await engine.conversationFor(key), links, context);

    return ticket;
  },
  rename: engine.rename,
  codeComment: engine.codeComment,
  // A Kanban card that becomes a chat leaves the board in the same commit; the chat keeps its
  // conversation. A card that came from a chat runs under the chat's key.
  continueAsChat: (key: string) =>
    engine.continueAsChat(key, async (tx) => {
      const { tasks } = await tx.doc(LocalTasksDoc, root.id);

      for (const task of Object.values(tasks))
        if ((task.ticketKey ?? task.id) === key) delete tasks[task.id];
    }),
});

export type FlowActions = ReturnType<typeof createFlowActions>;
