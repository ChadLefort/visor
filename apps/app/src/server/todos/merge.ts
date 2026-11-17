import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import { MAX_LINKS } from '@visor/shared/links';
import type { Todo } from '@visor/shared/todo-list';

import { LocalTasksDoc } from '@/server/local-tasks/documents';
import { changedAt } from '@/server/planning/tombstones';
import { BoardDoc, ItemDoc, ticketId } from '@/server/workflow/documents';

import { sameWords, type StoredTodo } from './documents';

type Started = NonNullable<Todo['started']>;

/** The work here a to-do's copy names: Start's conversation and its Board task, while they exist. */
export type LocalWork = { started?: Started; workflow?: string };

/** What of this instance's copy of a to-do still runs here, read inside the sync's commit. */
export const localWork = async (
  tx: Tx,
  root: ConversationId,
  existing: StoredTodo | undefined,
): Promise<LocalWork> => {
  const started = existing?.started?.on ? undefined : existing?.started;
  const id = started && ticketId(await tx.doc(BoardDoc, root), started.key);
  const running = id ? Boolean((await tx.doc(ItemDoc, id)).item) : false;
  const workflow = existing?.workflowOn ? undefined : existing?.workflow;

  const task = workflow
    ? Object.hasOwn((await tx.doc(LocalTasksDoc, root)).tasks, workflow)
    : false;

  return { ...(running ? { started } : {}), ...(task ? { workflow } : {}) };
};

// The later start wins, by when it was made and then by its key, the same on every instance: it's
// the owner's latest press, whether the other's run is finished or both went at once.
const later = (a: Started, b: Started) => a.at > b.at || (a.at === b.at && a.key > b.key);

// Both starts stay linked to the to-do, so the owner sees the other run as well.
const linked = (keys: readonly string[] | undefined, started: readonly Started[]) => {
  const all = [...(keys ?? [])];

  for (const { key } of started) if (!all.includes(key) && all.length < MAX_LINKS) all.push(key);

  return all;
};

const mergeStarted = (incoming: Todo, mine: Started | undefined) => {
  const theirs = incoming.started;

  if (!mine || mine.key === theirs?.key) return { todo: incoming, changed: false };

  const winner = !theirs || later(mine, theirs) ? mine : theirs;
  const keys = linked(incoming.conversationKeys, theirs ? [mine, theirs] : [mine]);

  const changed = winner !== theirs || keys.length !== (incoming.conversationKeys?.length ?? 0);

  return { todo: { ...incoming, started: winner, conversationKeys: keys }, changed };
};

/**
 * A synced copy of a to-do, merged into this instance's. The copy wins whole, as the newer edit,
 * except for what's this instance's own: Start's work and the Board task here stay while they
 * exist, the later of two starts winning with the other kept linked, and the owner's
 * marker stays only while the words are the ones the owner had. A merge that kept anything is a
 * change of its own, so it goes back to the others.
 */
export const mergeSynced = (
  { ownerWrote: _ownerWrote, ...incoming }: Todo,
  existing: StoredTodo | undefined,
  work: LocalWork,
  now: string,
): Todo => {
  const merged = mergeStarted(incoming, work.started);
  const keepTask = Boolean(work.workflow && !merged.todo.workflow);
  const owned = Boolean(existing?.ownerWrote && sameWords(existing, incoming));

  const todo = {
    ...merged.todo,
    ...(keepTask ? { workflow: work.workflow } : {}),
    ...(owned ? { ownerWrote: true as const } : {}),
  };

  return merged.changed || keepTask
    ? { ...todo, updatedAt: changedAt(now, incoming.updatedAt) }
    : todo;
};
