import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { type Conversation, Harness } from '@earendil-works/pi-durable';

import { LocalTasksDoc, publicLocalTask } from '~/server/local-tasks/documents';

const context = BACKGROUND_CONTEXT;

export const readLocalTasks = async (harness: Harness, root: Conversation) =>
  Object.values((await harness.snapshot(LocalTasksDoc, root.id, context))?.tasks ?? {})
    .map(publicLocalTask)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
