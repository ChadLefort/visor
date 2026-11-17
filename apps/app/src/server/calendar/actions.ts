import { randomUUID } from 'node:crypto';

import type { Context } from '@earendil-works/chord/context';
import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import { parseDate } from '@internationalized/date';
import {
  CALENDAR_EVENT_ID,
  type CalendarEvent,
  type CalendarEventEdit,
  type CalendarEventInput,
  type CalendarRange,
  CalendarRangeSchema,
  type CalendarRevision,
} from '@visor/shared/calendar';
import { MAX_LINKS } from '@visor/shared/links';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';

import { ownerOf } from '@/server/auth/owner';
import type { OwnerPrincipal } from '@/server/auth/principal';
import { bury, changedAt } from '@/server/planning/tombstones';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { namedSeries, TodoListDoc } from '@/server/todos/documents';

import {
  CalendarDoc,
  parseCalendarEvent,
  parseCalendarEventEdit,
  parseCalendarRevision,
  publicCalendarEvent,
  requireCalendarEvent,
} from './documents';

/** Moves schedules in the edit transaction, then retires their old tasks after commit. */
export type EventMoved = (
  tx: Tx,
  id: string,
  before: CalendarEvent['time'],
  after: CalendarEvent['time'],
) => Promise<() => Promise<void>>;

type CalendarActionOptions = FeatureContext & {
  owner?: OwnerPrincipal;
  now?: () => number;
  onMoved?: EventMoved;
};

const OWNER_REQUIRED = 'Sign in to manage calendar events.';

const requireEventId = (id: string) => {
  if (!CALENDAR_EVENT_ID.test(id)) {
    throw new WorkflowControlError('invalid-request', 'Calendar event not found.');
  }
};

export const calendarRangeInstants = (range: CalendarRange) => ({
  start: parseDate(range.start).toDate(range.timeZone).toISOString(),
  end: parseDate(range.end).toDate(range.timeZone).toISOString(),
});

const calendarEventOverlaps = (event: CalendarEvent, range: CalendarRange) => {
  if (event.time.kind === 'all-day') {
    return event.time.startDate < range.end && event.time.endDate > range.start;
  }

  const bounds = calendarRangeInstants(range);

  return event.time.start < bounds.end && event.time.end > bounds.start;
};

const listCalendarEvents = async (
  options: CalendarActionOptions,
  input: CalendarRange,
  owner: OwnerPrincipal | undefined,
  context: Context,
) => {
  const principal = ownerOf(options, OWNER_REQUIRED, owner);
  const range = parseRequest(CalendarRangeSchema, input);
  const doc = await options.harness().snapshot(CalendarDoc, options.root().id, context);

  return Object.values(doc?.events ?? {})
    .filter((event) => event.owner.id === principal.id)
    .map(publicCalendarEvent)
    .filter((event) => calendarEventOverlaps(event, range))
    .sort((a, b) => {
      const startA = a.time.kind === 'all-day' ? a.time.startDate : a.time.start;
      const startB = b.time.kind === 'all-day' ? b.time.startDate : b.time.start;

      return startA.localeCompare(startB) || a.id.localeCompare(b.id);
    });
};

// A link to a repeating to-do names its series, so it follows the series to the occurrence open
// now, even once the one picked is deleted.
const seriesLinks = async <T extends { links?: CalendarEvent['links'] }>(
  tx: Tx,
  root: ConversationId,
  fields: T,
): Promise<T> => {
  const ids = fields.links?.todoIds;

  if (!ids?.length) return fields;

  const { todos } = await tx.doc(TodoListDoc, root);

  return {
    ...fields,
    links: { ...fields.links, todoIds: [...new Set(ids.map((id) => namedSeries(todos, id)))] },
  };
};

const createCalendarEvent = async (
  options: CalendarActionOptions,
  input: CalendarEventInput,
  owner: OwnerPrincipal | undefined,
  context: Context,
) => {
  const principal = ownerOf(options, OWNER_REQUIRED, owner);
  const fields = parseCalendarEvent(input);

  return options.root().commit(async (tx) => {
    const now = new Date(options.now?.() ?? Date.now()).toISOString();

    const event = {
      ...(await seriesLinks(tx, options.root().id, fields)),
      id: `event-${randomUUID()}`,
      revision: 0,
      owner: { ...principal },
      createdAt: now,
      updatedAt: now,
    };

    (await tx.doc(CalendarDoc, options.root().id)).events[event.id] = event;

    return publicCalendarEvent(event);
  }, context);
};

const editCalendarEvent = async (
  options: CalendarActionOptions,
  id: string,
  input: CalendarEventEdit,
  owner: OwnerPrincipal | undefined,
  context: Context,
) => {
  const principal = ownerOf(options, OWNER_REQUIRED, owner);
  const { revision, ...fields } = parseCalendarEventEdit(input);

  requireEventId(id);

  const { event, retire } = await options.root().commit(async (tx) => {
    const { events } = await tx.doc(CalendarDoc, options.root().id);
    const stored = requireCalendarEvent(events[id], principal, revision);
    const previous = publicCalendarEvent(stored).time;

    const edited = {
      ...(await seriesLinks(tx, options.root().id, fields)),
      id: stored.id,
      owner: { ...stored.owner },
      revision: revision + 1,
      createdAt: stored.createdAt,
      updatedAt: changedAt(new Date(options.now?.() ?? Date.now()).toISOString(), stored.updatedAt),
    };

    events[id] = edited;

    const event = publicCalendarEvent(edited);
    const retire = await options.onMoved?.(tx, id, previous, event.time);

    return { event, retire };
  }, context);

  await retire?.();

  return event;
};

const deleteCalendarEvent = async (
  options: CalendarActionOptions,
  id: string,
  input: CalendarRevision,
  owner: OwnerPrincipal | undefined,
  context: Context,
) => {
  const principal = ownerOf(options, OWNER_REQUIRED, owner);
  const { revision } = parseCalendarRevision(input);

  requireEventId(id);

  return options.root().commit(async (tx) => {
    const { events } = await tx.doc(CalendarDoc, options.root().id);

    const stored = requireCalendarEvent(events[id], principal, revision);
    const at = changedAt(new Date(options.now?.() ?? Date.now()).toISOString(), stored.updatedAt);

    delete events[id];
    await bury(tx, options.root().id, 'events', id, at);

    return { deleted: true };
  }, context);
};

/** Links a chat to an event inside a commit that may change other documents too. */
export const linkEventConversation = async (
  tx: Tx,
  root: ConversationId,
  id: string,
  owner: OwnerPrincipal,
  key: string,
) => {
  const { events } = await tx.doc(CalendarDoc, root);
  const event = requireCalendarEvent(Object.hasOwn(events, id) ? events[id] : undefined, owner);
  const keys = event.links?.conversationKeys ?? [];

  if (keys.includes(key)) return;

  if (keys.length >= MAX_LINKS) {
    throw new WorkflowControlError(
      'invalid-request',
      `This event already has ${MAX_LINKS} conversation links. Remove a link before adding another.`,
    );
  }

  if (event.revision >= Number.MAX_SAFE_INTEGER) {
    throw new WorkflowControlError('unavailable', 'The event revision limit has been reached.');
  }

  event.links = { ...event.links, conversationKeys: [...keys, key] };
  event.revision++;
  event.updatedAt = changedAt(new Date().toISOString(), event.updatedAt);
};

export const createCalendarActions = (options: CalendarActionOptions) => ({
  listCalendarEvents: (range: CalendarRange, owner?: OwnerPrincipal, context = options.context) =>
    listCalendarEvents(options, range, owner, context),
  // An event linked to any occurrence of a repeating to-do belongs to every one.
  listTodoCalendarEvents: async (id: string, owner?: OwnerPrincipal, context = options.context) => {
    const principal = ownerOf(options, OWNER_REQUIRED, owner);
    const reader = options.harness();

    const [doc, list] = await Promise.all([
      reader.snapshot(CalendarDoc, options.root().id, context),
      reader.snapshot(TodoListDoc, options.root().id, context),
    ]);

    const todos = list?.todos ?? {};
    const series = namedSeries(todos, id);

    return Object.values(doc?.events ?? {})
      .filter(
        (event) =>
          event.owner.id === principal.id &&
          event.links?.todoIds?.some((linked) => namedSeries(todos, linked) === series),
      )
      .map(publicCalendarEvent);
  },
  getCalendarEvent: async (id: string, owner?: OwnerPrincipal, context = options.context) => {
    const principal = ownerOf(options, OWNER_REQUIRED, owner);

    requireEventId(id);

    const doc = await options.harness().snapshot(CalendarDoc, options.root().id, context);

    return publicCalendarEvent(requireCalendarEvent(doc?.events[id], principal));
  },
  createCalendarEvent: (
    input: CalendarEventInput,
    owner?: OwnerPrincipal,
    context = options.context,
  ) => createCalendarEvent(options, input, owner, context),
  editCalendarEvent: (
    id: string,
    input: CalendarEventEdit,
    owner?: OwnerPrincipal,
    context = options.context,
  ) => editCalendarEvent(options, id, input, owner, context),
  deleteCalendarEvent: (
    id: string,
    input: CalendarRevision,
    owner?: OwnerPrincipal,
    context = options.context,
  ) => deleteCalendarEvent(options, id, input, owner, context),
});

export type CalendarActions = ReturnType<typeof createCalendarActions>;
