import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation } from '@earendil-works/pi-durable';
import type { ItemLinks } from '@visor/shared/chats/chats';
import type { MoveToProjectInput } from '@visor/shared/chats/conversation';
import { isChat } from '@visor/shared/chats/ticket';
import { RequestError } from '@visor/shared/responses';

import { noteOwnerLinks } from '~/server/chats/links';
import type { ProjectActions } from '~/server/chats/projects';
import { LocalTasksDoc } from '~/server/local-tasks/documents';
import type { Engine } from '~/server/workflow/engine';

const context = BACKGROUND_CONTEXT;

type FlowDependencies = {
  root: Conversation;
  engine: Engine;
};

export const createFlowActions = (
  { root, engine }: FlowDependencies,
  projects: ProjectActions,
) => ({
  moveToProject: async (key: string, { folder: directory }: MoveToProjectInput) => {
    if (!(await projects.readProjects()).some((project) => project.path === directory)) {
      throw new RequestError('invalid-request', 'Choose one of your projects.');
    }

    return engine.moveToProject(key, directory);
  },
  link: async (key: string, links: ItemLinks) => {
    const ticket = await engine.link(key, links);

    if (isChat(ticket)) await noteOwnerLinks(await engine.conversationFor(key), links, context);

    return ticket;
  },
  rename: engine.rename,
  finish: engine.finish,
  codeComment: engine.codeComment,
  dismissReplies: engine.dismissReplies,
  // A local task that becomes a chat loses its task in the same commit; the chat keeps its
  // conversation. A task that came from a chat runs under the chat's key.
  continueAsChat: (key: string) =>
    engine.continueAsChat(key, async (tx) => {
      const { tasks } = await tx.doc(LocalTasksDoc, root.id);

      for (const task of Object.values(tasks)) {
        if ((task.ticketKey ?? task.id) === key) delete tasks[task.id];
      }
    }),
});

export type FlowActions = ReturnType<typeof createFlowActions>;
