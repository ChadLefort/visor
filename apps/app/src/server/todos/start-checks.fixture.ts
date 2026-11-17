// What the seeded Start tests share: their random steps, and how they read what an instance runs.
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Todo } from '@visor/shared/todo-list';
import { isActiveTicket } from '@visor/shared/types';

import type { Application } from '@/server/runtime/application';
import { BoardDoc } from '@/server/workflow/documents';

/** Mulberry32: the same steps from the same seed on every machine. */
export const random = (seed: number) => {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;

    let t = state;

    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** A to-do's words as the owner reads them, whatever their spacing. */
export const words = (todo: Pick<Todo, 'title' | 'notes'>) =>
  `${todo.title.replace(/\s+/g, ' ').trim()}\n${todo.notes.replace(/\s+/g, ' ').trim()}`;

/**
 * The conversations still going on an instance, as its dashboard shows them: not archived and not
 * finished. A finished run the owner hasn't looked at yet waits on them, but it's done.
 */
export const goingOn = async (app: Application) => {
  const dashboard = await app.dashboard();

  return new Set(
    [...(dashboard.chats ?? []), ...dashboard.tickets].flatMap((row) =>
      !row.archivedAt && isActiveTicket(row) ? [row.key] : [],
    ),
  );
};

/** Every conversation an instance has made, finished or not. */
export const keysOn = async (app: Application) =>
  Object.keys(
    (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets ?? {},
  );
