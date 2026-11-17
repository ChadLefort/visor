import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { type Conversation, Harness } from '@earendil-works/pi-durable';

import { LocalTasksDoc, publicLocalTask } from '@/server/local-tasks/documents';
import type { FeatureContext } from '@/server/runtime/feature-context';

const context = BACKGROUND_CONTEXT;

export const readLocalTasks = async (harness: Harness, root: Conversation) =>
  Object.values((await harness.snapshot(LocalTasksDoc, root.id, context))?.tasks ?? {})
    .map(publicLocalTask)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/** Chats a local task was made from, which stay with the card. */
export const readCardChats = async (feature: FeatureContext) => {
  const doc = await feature.harness().snapshot(LocalTasksDoc, feature.root().id, feature.context);

  return new Set(Object.values(doc?.tasks ?? {}).flatMap((task) => (task.chat ? [task.chat] : [])));
};
