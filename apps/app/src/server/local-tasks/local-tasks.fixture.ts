import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation } from '@earendil-works/pi-durable';
import type { Ticket } from '@visor/shared/types';

import type { OwnerPrincipal } from '@/server/auth/principal';

import { addLocalTask } from './actions';
import { LocalTasksDoc } from './documents';

type ChatTaskApp = {
  root: Conversation;
  conversations: {
    snapshot: (
      key: string,
    ) => Promise<{ ticket: Pick<Ticket, 'summary' | 'description' | 'repository'> }>;
  };
};

/** A local task made from a chat, stored as profiles made before the Board was removed keep one. */
export const storeChatTask = async (app: ChatTaskApp, chat: string, owner: OwnerPrincipal) => {
  const { ticket } = await app.conversations.snapshot(chat);

  return app.root.commit(async (tx) => {
    const task = await addLocalTask(
      tx,
      app.root.id,
      {
        title: ticket.summary,
        body: ticket.description,
        ...(ticket.repository ? { repository: ticket.repository } : {}),
        planning: 'backlog',
      },
      owner,
    );

    const stored = (await tx.doc(LocalTasksDoc, app.root.id)).tasks[task.id];

    if (stored) stored.chat = chat;

    return { ...task, chat };
  }, BACKGROUND_CONTEXT);
};
