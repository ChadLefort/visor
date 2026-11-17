import type { Tx } from '@earendil-works/pi-durable';
import { CALENDAR_EVENT_ID, CalendarEventSchema } from '@visor/shared/calendar';
import { TODO_ID, TodoSchema } from '@visor/shared/todo-list';
import type * as z from 'zod/mini';

import type { OwnerPrincipal } from '@/server/auth/principal';
import type { EventMoved } from '@/server/calendar/actions';
import {
  CalendarDoc,
  publicCalendarEvent,
  type StoredCalendarEvent,
} from '@/server/calendar/documents';
import type { RecordStore, SyncRecord } from '@/server/link/record-store';
import { isNewerRecord } from '@/server/link/records';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { type StoredTodo, TodoListDoc } from '@/server/todos/documents';
import { localWork, mergeSynced } from '@/server/todos/merge';

import { TombstonesDoc } from './tombstones';

/** `onMoved` brings the schedules that follow an event along when a synced edit moves it. */
type LinkedRecordsOptions = FeatureContext & { owner?: OwnerPrincipal; onMoved?: EventMoved };

type Graves = Record<string, string>;

// The value the group sees leaves out what each instance keeps for itself: its owner and revision.
const shared = ({
  owner: _owner,
  revision: _revision,
  ...value
}: {
  owner: unknown;
  revision: number;
}) => value;

// A to-do's Board task and the work Start made say which instance they run on, this one unless
// they came from another. Here, what runs on this instance doesn't name it. Whether the owner wrote
// its words here is this instance's own, like its revision.
const todoRecord = (
  { ownerWrote: _ownerWrote, ...todo }: StoredTodo,
  self: string,
): SyncRecord => ({
  id: todo.id,
  at: Date.parse(todo.updatedAt),
  value: {
    ...shared(todo),
    ...(todo.workflow ? { workflowOn: todo.workflowOn ?? self } : {}),
    ...(todo.started ? { started: named(todo.started, self) } : {}),
    ...(todo.otherStarts
      ? { otherStarts: todo.otherStarts.map((start) => named(start, self)) }
      : {}),
  },
});

type Started = NonNullable<StoredTodo['started']>;

// A start names the instance it runs on to the others.
const named = (start: Started, self: string): Started => ({ ...start, on: start.on ?? self });

// A start that runs on this instance doesn't name it here.
const local = ({ on, ...start }: Started, self: string): Started =>
  on === self || !on ? start : { ...start, on };

// What a synced to-do runs here stops naming this instance.
const here = (
  { started, otherStarts }: Pick<StoredTodo, 'started' | 'otherStarts'>,
  self: string,
) => ({
  ...(started ? { started: local(started, self) } : {}),
  ...(otherStarts ? { otherStarts: otherStarts.map((start) => local(start, self)) } : {}),
});

const eventRecord = (event: StoredCalendarEvent): SyncRecord => ({
  id: event.id,
  at: Date.parse(event.updatedAt),
  value: shared(event),
});

const tombstones = (graves: Graves | undefined, live: Record<string, unknown> | undefined) =>
  Object.entries(graves ?? {}).flatMap(([id, at]): SyncRecord[] =>
    live && Object.hasOwn(live, id) ? [] : [{ id, at: Date.parse(at), deleted: true }],
  );

const readable = (record: SyncRecord) => Number.isFinite(record.at);

const fields = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};

// A record is taken whole and only when it reads, names itself and was edited when it says.
const parsed = <T extends { id: string; updatedAt: string }>(
  schema: z.ZodMiniType<T>,
  record: SyncRecord,
  revision: number,
) => {
  const result = schema.safeParse({ ...fields(record.value), revision });

  return result.success &&
    result.data.id === record.id &&
    Date.parse(result.data.updatedAt) === record.at
    ? result.data
    : undefined;
};

/** Work that waits for the write's commit, like retiring a moved schedule's old task. */
type AfterCommit = (() => Promise<void>)[];

type Kind<T> = {
  name: 'todos' | 'events';
  id: RegExp;
  live: (tx: Tx) => Promise<Record<string, T>>;
  record: (stored: T, self: string) => SyncRecord;
  keep: (
    tx: Tx,
    record: SyncRecord,
    existing: T | undefined,
    self: string,
    after: AfterCommit,
  ) => Promise<boolean>;
  remove: (tx: Tx, id: string) => Promise<void>;
};

// One this instance couldn't name or date is refused rather than failing the rest.
const writable = <T>(kind: Kind<T>, record: SyncRecord) =>
  kind.id.test(record.id) && Number.isFinite(new Date(record.at).getTime());

// Each record is checked against this instance's copy, live or buried, inside the write. Those
// that are newer but don't read are refused, so the sender can stop offering them.
const writeRecords =
  <T>(options: LinkedRecordsOptions, kind: Kind<T>): RecordStore['write'] =>
  async (records, self) => {
    const refused: string[] = [];
    const after: AfterCommit = [];

    await options.root().commit(async (tx) => {
      const live = await kind.live(tx);
      const graves = (await tx.doc(TombstonesDoc, options.root().id))[kind.name];

      refused.length = 0;
      after.length = 0;

      for (const record of records) {
        if (!writable(kind, record)) {
          refused.push(record.id);
          continue;
        }

        const existing = Object.hasOwn(live, record.id) ? live[record.id] : undefined;
        const buried = Object.hasOwn(graves, record.id) ? graves[record.id] : undefined;

        const current = existing
          ? kind.record(existing, self)
          : buried
            ? { id: record.id, at: Date.parse(buried), deleted: true as const }
            : undefined;

        if (!isNewerRecord(record, current)) continue;

        if (record.deleted) {
          await kind.remove(tx, record.id);
          graves[record.id] = new Date(record.at).toISOString();
        } else if (await kind.keep(tx, record, existing, self, after)) delete graves[record.id];
        else refused.push(record.id);
      }
    }, options.context);

    for (const work of after) await work();

    return refused;
  };

const todoKind = (options: LinkedRecordsOptions): Kind<StoredTodo> => {
  const doc = (tx: Tx) => tx.doc(TodoListDoc, options.root().id);

  return {
    name: 'todos',
    id: TODO_ID,
    live: async (tx) => (await doc(tx)).todos,
    record: todoRecord,
    keep: async (tx, record, existing, self) => {
      const owner = existing?.owner ?? options.owner;
      const todo = parsed(TodoSchema, record, existing ? existing.revision + 1 : 0);

      if (!owner || !todo) return false;

      const { workflowOn, started, otherStarts, ...rest } = todo;
      const list = await doc(tx);

      const synced = {
        ...rest,
        ...(workflowOn && workflowOn !== self ? { workflowOn } : {}),
        ...here({ started, otherStarts }, self),
      };

      const work = await localWork(tx, options.root().id, existing, synced);

      list.todos[todo.id] = { ...mergeSynced(synced, existing, work), owner: { ...owner } };

      if (!existing) list.order.push(todo.id);

      return true;
    },
    remove: async (tx, id) => {
      const list = await doc(tx);

      delete list.todos[id];
      list.order = list.order.filter((item) => item !== id);
    },
  };
};

const eventKind = (options: LinkedRecordsOptions): Kind<StoredCalendarEvent> => {
  const doc = (tx: Tx) => tx.doc(CalendarDoc, options.root().id);

  return {
    name: 'events',
    id: CALENDAR_EVENT_ID,
    live: async (tx) => (await doc(tx)).events,
    record: eventRecord,
    keep: async (tx, record, existing, _self, after) => {
      const owner = existing?.owner ?? options.owner;
      const event = parsed(CalendarEventSchema, record, existing ? existing.revision + 1 : 0);

      if (!owner || !event) return false;

      const before = existing && publicCalendarEvent(existing).time;

      (await doc(tx)).events[event.id] = { ...event, owner: { ...owner } };

      // Moved elsewhere, it moves its schedules here the way an edit made here does.
      if (before && options.onMoved && !Bun.deepEquals(before, event.time))
        after.push(await options.onMoved(tx, event.id, before, event.time));

      return true;
    },
    remove: async (tx, id) => {
      delete (await doc(tx)).events[id];
    },
  };
};

/**
 * Where this instance's to-dos and Visor calendar events meet the linked group's: every one, with
 * the tombstones of those deleted. A record from another instance becomes this owner's.
 */
export const createLinkedRecords = (options: LinkedRecordsOptions) => {
  const snapshot = async () => {
    const harness = options.harness();
    const root = options.root().id;

    const [todos, events, graves] = await Promise.all([
      harness.snapshot(TodoListDoc, root, options.context),
      harness.snapshot(CalendarDoc, root, options.context),
      harness.snapshot(TombstonesDoc, root, options.context),
    ]);

    return { todos: todos?.todos, events: events?.events, graves };
  };

  return {
    todos: {
      read: async (self) => {
        const { todos, graves } = await snapshot();

        return [
          ...Object.values(todos ?? {}).map((todo) => todoRecord(todo, self)),
          ...tombstones(graves?.todos, todos),
        ].filter(readable);
      },
      write: writeRecords(options, todoKind(options)),
    },
    events: {
      read: async () => {
        const { events, graves } = await snapshot();

        return [
          ...Object.values(events ?? {}).map(eventRecord),
          ...tombstones(graves?.events, events),
        ].filter(readable);
      },
      write: writeRecords(options, eventKind(options)),
    },
  } satisfies Record<'todos' | 'events', RecordStore>;
};
