import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import { MAX_LINKS } from '@visor/shared/links';
import { type Todo, todoProgress } from '@visor/shared/todo-list';

import { LocalTasksDoc } from '@/server/local-tasks/documents';

import { conversationsIn } from './conversations';
import { sameWords, type StoredTodo } from './documents';

type Started = NonNullable<Todo['started']>;

/**
 * The work here a to-do's copy names: Start's conversation and its Board task while they exist,
 * and which of Start's conversations here, this copy's or the synced one's, still go.
 */
export type LocalWork = { started?: Started; workflow?: string; going: ReadonlySet<string> };

const MAX_OTHER_STARTS = 10;

// The starts a copy names that run on this instance, their `on` already taken off.
const startsHere = (todo: Pick<Todo, 'started' | 'otherStarts'> | undefined) =>
  [...(todo?.started ? [todo.started] : []), ...(todo?.otherStarts ?? [])].filter(
    (start) => !start.on,
  );

/** What of this instance's copy of a to-do still runs here, read inside the sync's commit. */
export const localWork = async (
  tx: Tx,
  root: ConversationId,
  existing: StoredTodo | undefined,
  incoming: Pick<Todo, 'started' | 'otherStarts'>,
): Promise<LocalWork> => {
  const keys = [...startsHere(existing), ...startsHere(incoming)].map(({ key }) => key);
  const conversations = await conversationsIn(tx, root, keys);
  const live = new Set(conversations.map(({ key }) => key));

  const going = new Set(
    conversations.flatMap((item) =>
      todoProgress({ started: { key: item.key, at: '' } }, [item]).state === 'not-started'
        ? []
        : [item.key],
    ),
  );

  const started = existing?.started?.on ? undefined : existing?.started;
  const workflow = existing?.workflowOn ? undefined : existing?.workflow;

  const task = workflow
    ? Object.hasOwn((await tx.doc(LocalTasksDoc, root)).tasks, workflow)
    : false;

  return {
    ...(started && live.has(started.key) ? { started } : {}),
    ...(task ? { workflow } : {}),
    going,
  };
};

// A start this instance can see going beats one it can see finished; otherwise the later start
// wins, by when it was made and then by its key, the same on every instance.
const wins = (a: Started, b: Started, going: ReadonlySet<string>) => {
  const seen = (start: Started) => (!start.on && going.has(start.key) ? 1 : 0);

  if (!a.on && !b.on && seen(a) !== seen(b)) return seen(a) > seen(b);

  return a.at > b.at || (a.at === b.at && a.key > b.key);
};

// Both starts stay linked to the to-do, so the owner sees the other run as well.
const linked = (keys: readonly string[] | undefined, started: readonly Started[]) => {
  const all = [...(keys ?? [])];

  for (const { key } of started) if (!all.includes(key) && all.length < MAX_LINKS) all.push(key);

  return all;
};

const byKey = (a: Started, b: Started) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

// The start that lost, kept beside the others, one per key in key order, so every copy agrees.
const withOther = (others: readonly Started[] | undefined, lost: Started, winner: Started) =>
  [...(others ?? []).filter(({ key }) => key !== lost.key), lost]
    .filter(({ key }) => key !== winner.key)
    .toSorted(byKey)
    .slice(-MAX_OTHER_STARTS);

const mergeStarted = (incoming: Todo, mine: Started | undefined, going: ReadonlySet<string>) => {
  const theirs = incoming.started;

  if (!mine || mine.key === theirs?.key) return { todo: incoming, changed: false };

  const winner = !theirs || wins(mine, theirs, going) ? mine : theirs;
  const lost = winner === mine ? theirs : mine;
  const keys = linked(incoming.conversationKeys, theirs ? [mine, theirs] : [mine]);
  const others = lost ? withOther(incoming.otherStarts, lost, winner) : incoming.otherStarts;

  const changed =
    winner !== theirs ||
    keys.length !== (incoming.conversationKeys?.length ?? 0) ||
    JSON.stringify(others) !== JSON.stringify(incoming.otherStarts);

  return {
    todo: {
      ...incoming,
      started: winner,
      conversationKeys: keys,
      ...(others?.length ? { otherStarts: others } : {}),
    },
    changed,
  };
};

/**
 * A synced copy of a to-do, merged into this instance's. The copy wins whole, as the newer edit,
 * except for what's this instance's own: Start's work and the Board task here stay while they
 * exist, two starts keeping one as `started` and the other beside it, and the owner's marker stays
 * only while the words are the ones the owner had. A merge that kept anything is stamped just
 * after the copy, so it goes back to the others and any later edit still wins over it.
 */
export const mergeSynced = (
  { ownerWrote: _ownerWrote, ...incoming }: Todo,
  existing: StoredTodo | undefined,
  work: LocalWork,
): Todo => {
  const merged = mergeStarted(incoming, work.started, work.going);
  const keepTask = Boolean(work.workflow && !merged.todo.workflow);
  const owned = Boolean(existing?.ownerWrote && sameWords(existing, incoming));

  const todo = {
    ...merged.todo,
    ...(keepTask ? { workflow: work.workflow } : {}),
    ...(owned ? { ownerWrote: true as const } : {}),
  };

  return merged.changed || keepTask
    ? { ...todo, updatedAt: new Date(Date.parse(incoming.updatedAt) + 1).toISOString() }
    : todo;
};
