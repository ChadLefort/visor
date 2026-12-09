import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { isActiveTicket } from '@visor/shared/chats/ticket';
import type { Todo } from '@visor/shared/todos/todo-list';

import type { Application } from '~/server/runtime/application';
import { BoardDoc } from '~/server/workflow/documents';

/** Mulberry32: the same steps from the same seed on every machine. */
export const random = (seed: number) => {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d_2b_79_f5) >>> 0;

    let t = state;

    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
};

export const words = (todo: Pick<Todo, 'title' | 'notes'>) =>
  `${todo.title.replaceAll(/\s+/g, ' ').trim()}\n${todo.notes.replaceAll(/\s+/g, ' ').trim()}`;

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

export const keysOn = async (app: Application) =>
  Object.keys(
    (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets ?? {},
  );
