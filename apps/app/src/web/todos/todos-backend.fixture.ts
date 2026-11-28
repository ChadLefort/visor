import type { Dashboard } from '@visor/shared/dashboard';
import type { Instance } from '@visor/shared/instances';
import type { LinkView } from '@visor/shared/link';
import type { RunInstances } from '@visor/shared/orchestration';
import type { SettingsValues } from '@visor/shared/settings';
import { type Todo, TodoInputSchema, type TodoWork } from '@visor/shared/todo-list';
import {
  TodoEditSchema,
  TodoMoveSchema,
  TodoRevisionSchema,
  TodoStartInputSchema,
} from '@visor/shared/todo-requests';
import { sameWords } from '@visor/shared/todo-start';
import * as z from 'zod/mini';

import { dashboard } from '@/web/local-tasks/test-fixtures';
import { settingsFixture } from '@/web/settings/fixtures.test-utils';

import { todo } from './todo.fixture';

/** `instances` are the linked ones, each answering and signing the owner in unless `unanswered`. */
export type TodosSeed = {
  todos?: Todo[];
  /** Completed more than a week ago, so the dashboard counts them and pages hold them. */
  olderDone?: Todo[];
  /** Reads of completed pages after the first fail while this says so. */
  moreFails?: () => boolean;
  dashboard?: Partial<Dashboard>;
  instances?: Instance[];
  unanswered?: boolean;
  /** The dashboard's read answers only once this settles, to see the page while it loads. */
  held?: Promise<void>;
  /** Settings beside the fixture's own. */
  settings?: Partial<SettingsValues>;
  /** This instance's place among linked instances; unlinked unless it says. */
  link?: LinkView;
  /** What each linked instance says of a project's repository; none answered unless it says. */
  repository?: RunInstances['instances'];
  /** Where each todo's work stands, by its id, as the server answers; not started unless it says. */
  work?: Record<string, TodoWork>;
  /** Each planning read answers only once what this gives settles; a write's settling waits for it. */
  planningHeld?: () => Promise<void> | undefined;
  /** Settings answer only once this settles, to see the page before a ticket has its project. */
  settingsHeld?: Promise<void>;
  /** Reads of where the todos' work stands fail while this says so. */
  progressFails?: () => boolean;
  /** Each read of where the todos' work stands is answered only once what this gives settles. */
  progressHeld?: () => Promise<void> | undefined;
  /** The other instances' answer comes only once this settles. */
  linkedHeld?: Promise<void>;
  /** Start answers only once this settles, to press again while it's going. */
  startHeld?: Promise<void>;
  /** Start's answer for the conversation it made; a chat here unless it says. */
  started?: { key: string; on?: string };
  /** Start is refused with this reason. */
  refuse?: string;
};

type Saved = { path: string; body: unknown };

// Work another linked instance answers for, rather than this one.
const elsewhere = (work: TodoWork) => 'on' in work && Boolean(work.on);

const read = async (
  path: string,
  current: () => Dashboard,
  {
    instances = [],
    unanswered,
    held,
    settings,
    settingsHeld,
    planningHeld,
    link,
    repository = [],
  }: TodosSeed,
) => {
  if (path.startsWith('/api/planning/')) {
    await planningHeld?.();

    return Response.json({ error: 'No plan in the fixture.' }, { status: 404 });
  }

  if (path === '/api/dashboard') {
    await held;

    return Response.json(current());
  }

  if (path === '/api/settings') {
    await settingsHeld;

    return Response.json({
      ...settingsFixture,
      settings: { ...settingsFixture.settings, instances, ...settings },
    });
  }

  if (path === '/api/instances/status') return Response.json({ online: !unanswered });

  if (path === '/api/link') return Response.json(link ?? { linked: false });

  if (path === '/api/link/repository') return Response.json({ instances: repository });

  if (path.startsWith('/api/calendar/todos/')) return Response.json([]);

  if (path === '/api/calendar/sources') return Response.json({ events: [], home: [] });

  if (path === '/api/models/available') return Response.json({ models: [] });

  // No archived conversations, in the shape the archive's reads take.
  if (path === '/api/conversations/archived') return Response.json({ items: [] });

  if (path === '/api/tools') return Response.json({ cli: [] });

  return path.startsWith('/api/') ? Response.json([]) : undefined;
};

/**
 * A todos backend holding `seed`'s todos, one due in 2099 by default. It answers what the page
 * reads and saves, records each save in `requests`, and fails them while `state.fail` is set.
 */
export const todosBackend = (seed: TodosSeed = {}) => {
  let todos: Todo[] = seed.todos ?? [
    { ...todo, dueAt: '2099-07-14T09:00:00.000Z', timeZone: 'UTC' },
  ];

  let older: Todo[] = seed.olderDone ?? [];

  const requests: Saved[] = [];
  const state = { fail: false };

  const current = (): Dashboard => ({
    ...dashboard,
    localTasks: [],
    ...seed.dashboard,
    todos,
    doneTodos: todos.filter((item) => item.completedAt).length + older.length,
  });

  // The backend's reads that take a query: completed pages, the latest first, and look-ups by id.
  const query = (url: URL) => {
    if (url.pathname === '/api/todos/lookup') {
      const ids = url.searchParams.getAll('ids');

      return Response.json({
        items: [...todos, ...older].filter((item) => ids.includes(item.id)),
      });
    }

    if (url.pathname !== '/api/todos/done') return undefined;

    const start = Number(url.searchParams.get('cursor') ?? 0);

    if (start && seed.moreFails?.()) return Response.json({ error: 'Away.' }, { status: 503 });

    const done = [...todos, ...older]
      .filter((item) => item.completedAt)
      .toSorted((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));

    const end = start + Number(url.searchParams.get('limit') ?? 50);

    return Response.json({
      items: done.slice(start, end),
      total: done.length,
      ...(end < done.length ? { next: String(end) } : {}),
    });
  };

  // A completed one from the older pages that's reopened joins the dashboard's again.
  const replace = (next: Todo) => {
    const paged = older.some((item) => item.id === next.id);

    older = older.filter((item) => item.id !== next.id);
    todos = paged
      ? next.completedAt
        ? todos
        : [...todos, next]
      : todos.map((item) => (item.id === next.id ? next : item));

    if (paged && next.completedAt) older = [next, ...older];

    return Response.json(next);
  };

  const change = async (found: Todo, path: string, body: unknown) => {
    if (path.endsWith('/move')) {
      const { beforeId } = TodoMoveSchema.parse(body);
      const rest = todos.filter((item) => item.id !== found.id);
      const at = beforeId ? rest.findIndex((item) => item.id === beforeId) : rest.length;

      todos = rest.toSpliced(at, 0, found);

      return Response.json(todos);
    }

    if (path.endsWith('/edit')) {
      const { revision, ...input } = TodoEditSchema.parse(body);

      if (revision !== found.revision) return Response.json({ error: 'Stale' }, { status: 409 });

      // As the server does, text whose words change is the owner's from then on.
      const ownerWrote = found.ownerWrote || !sameWords(found, input);

      return replace({
        ...found,
        ...input,
        revision: revision + 1,
        ...(ownerWrote ? { ownerWrote: true as const } : {}),
      });
    }

    const { revision } = (
      path.endsWith('/start') ? TodoStartInputSchema : TodoRevisionSchema
    ).parse(body);

    if (revision !== found.revision) return Response.json({ error: 'Stale' }, { status: 409 });

    if (path.endsWith('/delete')) {
      todos = todos.filter((item) => item.id !== found.id);
      older = older.filter((item) => item.id !== found.id);

      return Response.json({ deleted: true });
    }

    if (path.endsWith('/complete'))
      return replace({ ...found, revision: revision + 1, completedAt: '2099-07-14T10:00:00.000Z' });

    if (path.endsWith('/reopen')) {
      const { completedAt: _completedAt, ...reopened } = found;

      return replace({ ...reopened, revision: revision + 1 });
    }

    if (path.endsWith('/start')) {
      await seed.startHeld;

      if (seed.refuse) return Response.json({ error: seed.refuse }, { status: 400 });

      const answer = seed.started ?? { key: 'chat-77777777-1234-4234-8234-123456789abc' };

      const started = {
        ...found,
        revision: revision + 1,
        ...(answer.on ? {} : { started: [{ key: answer.key, at: '2099-07-14T10:00:00.000Z' }] }),
      };

      todos = todos.map((item) => (item.id === found.id ? started : item));

      return Response.json({
        todo: started,
        ...answer,
        progress: { state: 'in-progress', ...answer },
      });
    }

    return Response.json({ error: 'Unexpected fixture action' }, { status: 400 });
  };

  const handleRequest = async (request: Request) => {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/api/todos/progress') {
      await seed.progressHeld?.();

      if (seed.progressFails?.()) return Response.json({ error: 'Away.' }, { status: 503 });

      // Work on another instance is that instance's to say; here it reads as not started.
      return Response.json({
        items: Object.fromEntries(
          todos.map((item) => {
            const work = seed.work?.[item.id];

            return [item.id, work && !elsewhere(work) ? work : { state: 'not-started' }];
          }),
        ),
      });
    }

    if (path === '/api/todos/progress/linked') {
      await seed.linkedHeld;

      return Response.json({
        items: Object.fromEntries(
          todos.flatMap((item) => {
            const work = seed.work?.[item.id];

            return work && elsewhere(work) ? [[item.id, work]] : [];
          }),
        ),
      });
    }

    if (request.method !== 'POST') return query(url) ?? read(path, current, seed);

    const body: unknown = await request.json();

    requests.push({ path, body });

    if (path === '/api/link/sign-in') {
      const { url } = z.object({ url: z.string() }).parse(body);

      return Response.json({
        url: `${url}/api/auth/linked?claim=${'c'.repeat(43)}&next=%2Ftodos`,
        from: new URL(request.url).origin,
      });
    }

    if (state.fail) return Response.json({ error: 'Fixture save failed.' }, { status: 409 });

    if (path === '/api/todos') {
      const created = {
        ...todo,
        ...TodoInputSchema.parse(body),
        id: `todo-${crypto.randomUUID()}`,
      };

      todos = [...todos, created];

      return Response.json(created, { status: 201 });
    }

    const found = [...todos, ...older].find((item) => path.includes(item.id));

    if (!found) return Response.json({ error: 'Unexpected fixture action' }, { status: 400 });

    return change(found, path, body);
  };

  /** Changes or adds a todo behind the page's back, as an agent, sync or another tab would. */
  const changeBehind = (next: Todo) => {
    todos = todos.some((item) => item.id === next.id)
      ? todos.map((item) => (item.id === next.id ? next : item))
      : [...todos, next];
  };

  return { handleRequest, requests, state, current, changeBehind };
};
