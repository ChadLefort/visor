import { isArchived } from '@visor/shared/archive';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import {
  FRAME_LIMITS,
  type FrameInstance,
  type FrameNeed,
  type FrameToday,
  type FrameWeather,
} from '@visor/shared/frame';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira-panel';
import type { LinkedNow, LinkMember } from '@visor/shared/link';
import type { NeedsYouItem } from '@visor/shared/needs-you';
import { dayOf, dayStart, todayEvents } from '@visor/shared/needs-you-calendar';
import { isSnoozed } from '@visor/shared/notices';
import { type RemoteItem, remoteItems } from '@visor/shared/priority';
import { isChat, needsOwner, stageNameOf, type Ticket } from '@visor/shared/types';
import { sidebarLayout, viewOn } from '@visor/shared/views';

import { clip } from '@/server/chats/text';
import { badgeOf } from '@/server/frame/badge';
import { frameReadable } from '@/server/frame/readable';
import {
  calendarInput,
  type Clock,
  linkedPlace,
  type NeedEntry,
  needRows,
  needView,
  offeredBy,
} from '@/server/needs/rows';

/** Where a frame's need came from, so its actions map to the real operation. */
export type NeedSource =
  | { kind: 'agent'; ticket: Ticket; answers: string[] }
  | { kind: 'item'; item: NeedsYouItem }
  | { kind: 'linked' };

export type TodayNeed = { need: FrameNeed; source: NeedSource };

/** The answers a conversation offered with its question, read from its messages. */
export type Answers = (ticket: Ticket) => string[];

const TITLE = FRAME_LIMITS.title;

// FNV-1a, so a need's id changes when what it asks does without spelling out its contents.
const signature = (text: string) =>
  (
    [...text].reduce(
      (hash, char) => Math.imul(hash ^ char.charCodeAt(0), 0x01000193),
      0x811c9dc5,
    ) >>> 0
  ).toString(36);

const LINKED_CHAT = /^linked~([\da-z]+)~(.+)$/;

/** The key the frame opens a linked instance's chat by: the instance, then the chat there. */
export const linkedChatKey = (url: string, key: string) => `linked~${signature(url)}~${key}`;

/** The linked instance and chat a key from `linkedChatKey` names, among those linked now. */
export const linkedChatOf = <T extends { url: string }>(value: string, instances: readonly T[]) => {
  const [, instance, key] = LINKED_CHAT.exec(value) ?? [];
  const found = instance && instances.find(({ url }) => signature(url) === instance);

  return found && key ? { instance: found, key } : undefined;
};

/**
 * A linked instance's conversation, by the name and the badge of the instance it waits on, and the
 * key the frame opens it by when it's a chat the frame may show.
 */
type Linked = { item: RemoteItem; on: string; badge: FrameInstance; chat?: string };

// One waiting on the owner on a third instance is named by that one, and doesn't open.
const linkedAs = (item: RemoteItem, members: readonly LinkMember[]): Linked => {
  const where = linkedPlace(item);

  return {
    item,
    on: where.name,
    badge: badgeOf(where.url, where.name, members),
    ...(item.readable && !item.remoteWaiting
      ? { chat: linkedChatKey(item.instance.url, item.key) }
      : {}),
  };
};

// The linked instances' conversations Today lists, as the sidebar does: none archived or snoozed.
const linkedOf = (linked: LinkedNow, now: number): Linked[] => {
  const members = linked.map(({ instance }) => instance);

  return remoteItems(linked)
    .filter((item) => !isSnoozed(item, now))
    .map((item) => linkedAs(item, members));
};

const frameNeed = (
  source: NeedEntry,
  answers: Answers,
  members: readonly LinkMember[],
): TodayNeed => {
  if (source.kind === 'item') {
    const ticket = source.item;
    const offered = offeredBy(ticket, answers(ticket));

    return {
      need: {
        id: `agent:${ticket.key}:${signature(`${ticket.updatedAt}\n${ticket.status}\n${offered.join('\n')}`)}`,
        ...needView(source, offered, TITLE),
        ...(frameReadable(ticket) ? { chat: ticket.key } : {}),
      },
      source: { kind: 'agent', ticket, answers: offered },
    };
  }

  // The frame answers a linked instance's conversation there, so it offers nothing to tap here.
  if (source.kind === 'linked') {
    const linked = linkedAs(source.item, members);

    return {
      need: {
        id: `linked:${signature(`${linked.on}\n${linked.item.key}\n${linked.item.updatedAt}`)}`,
        ...needView(source, [], TITLE),
        ...(linked.chat ? { chat: linked.chat } : {}),
        instance: linked.badge,
      },
      source: { kind: 'linked' },
    };
  }

  return {
    need: { id: `need:${signature(source.need.id)}`, ...needView(source, [], TITLE) },
    source: { kind: 'item', item: source.need },
  };
};

/**
 * Needs you as the sidebar orders it, without Jira and GitHub handoffs, since the frame doesn't
 * read those. Rows the owner dismissed stay hidden.
 */
export const frameNeeds = (
  dashboard: Dashboard,
  clock: Clock,
  answers: Answers,
  linked: LinkedNow = [],
): TodayNeed[] => {
  const members = linked.map(({ instance }) => instance);

  return needRows({ dashboard, clock, linked, jira: false, board: DEFAULT_JIRA_BOARD }).map(
    (source) => frameNeed(source, answers, members),
  );
};

type Occurrence = { key: string; title: string; start: string; end: string };

// Every calendar's timed events as Visor reads them, from yesterday through tomorrow, by the same
// `<source>:<id>` key `todayEvents` gives them; none while Calendar is off in the sidebar.
const timedEvents = (dashboard: Dashboard): Occurrence[] => {
  const sources = dashboard.upcoming;

  if (!sources || !viewOn('calendar', sidebarLayout(dashboard.sidebar).off)) return [];

  return [
    ...sources.events.map((event) => ({ source: 'pi', event })),
    ...sources.home.map((event) => ({ source: 'home-assistant', event })),
    ...(sources.google ?? []).map((event) => ({ source: 'google', event })),
  ].flatMap(({ source, event: { id, title, time } }) =>
    time.kind === 'timed'
      ? [{ key: `${source}:${id}`, title, start: time.start, end: time.end }]
      : [],
  );
};

const instant = (at: string | number) => new Date(at).toISOString();

const ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&amp;': '&',
};

const LINK = /\b(?:https?:\/\/|www\.)[^\s<>"'()[\]]+/gi;
const PASSCODE = /\b(pass(?:code|word))\s*:\s*\S+/gi;

/** A link as the site it goes to, keeping the sentence's own punctuation after it. */
const linkText = (link: string) => {
  const trail = /[.,;:!?]+$/.exec(link)?.[0] ?? '';
  const bare = link.slice(0, link.length - trail.length);

  try {
    const { hostname } = new URL(/^www\./i.test(bare) ? `https://${bare}` : bare);

    return `${hostname.replace(/^www\./, '')} link${trail}`;
  } catch {
    return `link${trail}`;
  }
};

/**
 * Notes as the frame shows them: plain text, Google's HTML descriptions without their tags,
 * clipped; none when there's nothing to say. A link shows as its site, since the frame can't
 * open it and a meeting link carries its password, and a written passcode is left out.
 */
export const notesText = (text: string | undefined) => {
  const plain = (text ?? '')
    .replace(/<br\s*\/?>|<\/(?:p|div|li)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:nbsp|lt|gt|quot|#39|amp);/g, (entity) => ENTITIES[entity] ?? entity)
    .replace(LINK, linkText)
    .replace(PASSCODE, '$1 hidden')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return plain ? { notes: clip(plain, FRAME_LIMITS.notes) } : {};
};

type EventDetails = { calendar: string; location?: string; notes?: string };

// What an event's details show, by the `<source>:<id>` key `todayEvents` gives it.
const eventDetails = (sources: Dashboard['upcoming']) =>
  new Map<string, EventDetails>([
    ...(sources?.events ?? []).map((event): [string, EventDetails] => [
      `pi:${event.id}`,
      { calendar: 'Visor calendar', location: event.location, notes: event.body },
    ]),
    ...[
      ...(sources?.home ?? []).map((event) => ({ source: 'home-assistant', event })),
      ...(sources?.google ?? []).map((event) => ({ source: 'google', event })),
    ].map(({ source, event }): [string, EventDetails] => [
      `${source}:${event.id}`,
      { calendar: event.calendar.name, location: event.location, notes: event.description },
    ]),
  ]);

const detailsOf = (details: EventDetails | undefined) =>
  details
    ? {
        calendar: clip(details.calendar, TITLE),
        ...(details.location?.trim() ? { location: clip(details.location.trim(), TITLE) } : {}),
        ...notesText(details.notes),
      }
    : {};

/** Today's events, all day first, then what hasn't ended, soonest first, timed ones with their end. */
const events = (dashboard: Dashboard, clock: Clock): FrameToday['events'] => {
  const ends = new Map(timedEvents(dashboard).map((event) => [event.key, event.end]));
  const details = eventDetails(dashboard.upcoming);

  return todayEvents(calendarInput(dashboard, clock))
    .slice(0, FRAME_LIMITS.events)
    .map((event) => {
      const end = event.start === undefined ? undefined : ends.get(event.id);

      return {
        id: clip(event.id, 200),
        title: clip(event.title, TITLE),
        start: instant(event.start ?? dayStart(dayOf(clock.now, clock.timeZone), clock.timeZone)),
        ...(end ? { end: instant(end) } : {}),
        allDay: event.start === undefined,
        ...detailsOf(details.get(event.id)),
      };
    });
};

/** The first timed event that starts tomorrow in the owner's day, for the night clock. */
const tomorrow = (dashboard: Dashboard, { now, timeZone }: Clock) => {
  const day = dayOf(dayStart(dayOf(now, timeZone), timeZone, 1), timeZone);

  const [first] = timedEvents(dashboard)
    .filter((event) => dayOf(Date.parse(event.start), timeZone) === day)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));

  return (
    first && {
      id: clip(first.key, 200),
      title: clip(first.title, TITLE),
      start: instant(first.start),
      end: instant(first.end),
      allDay: false,
    }
  );
};

type Todo = NonNullable<Dashboard['todos']>[number];

/**
 * The chats and tickets open todos link that the dashboard leaves out, as it does archived ones,
 * for their titles to be looked up.
 */
export const unlistedTodoLinks = (dashboard: Dashboard) => {
  const listed = new Set(conversationsOf(dashboard).map(({ key }) => key));

  const linked = (dashboard.todos ?? [])
    .filter((todo) => !todo.completedAt)
    .flatMap((todo) => todo.conversationKeys ?? []);

  return [...new Set(linked)].filter((key) => !listed.has(key));
};

/**
 * A todo's links: its chats and tickets by their titles, archived ones too, each with its key when
 * the frame may show its conversation, then its web pages by their sites.
 */
const todoLinks = (todo: Todo, dashboard: Dashboard, archived: readonly Ticket[], now: number) => {
  const conversations = (todo.conversationKeys ?? []).flatMap((key) => {
    const item = [...conversationsOf(dashboard), ...archived].find((each) => each.key === key);

    if (!item) return [];

    return [
      {
        kind: 'chat' as const,
        label: clip(isChat(item) ? item.summary : `${item.key} ${item.summary}`, TITLE),
        ...(frameChat(dashboard, now, key) ? { chat: key } : {}),
      },
    ];
  });

  const pages = (todo.urls ?? []).map((url) => ({
    kind: 'web' as const,
    label: clip(linkText(url).replace(/ link$/, ''), TITLE),
  }));

  // Two pages on one site, or two chats with one title the frame can't open, read the same, so
  // each shows once.
  const seen = new Set<string>();

  const links = [...conversations, ...pages]
    .filter((link) => {
      const name = 'chat' in link ? `chat ${link.chat}` : `${link.kind} ${link.label}`;

      if (seen.has(name)) return false;

      seen.add(name);

      return true;
    })
    .slice(0, 6);

  return links.length ? { links } : {};
};

const todoDetails = (
  todo: Todo,
  dashboard: Dashboard,
  archived: readonly Ticket[],
  now: number,
) => ({
  ...notesText(todo.notes),
  ...(todo.repeat ? { repeats: true } : {}),
  ...todoLinks(todo, dashboard, archived, now),
});

/**
 * Every open todo: overdue, oldest first; then due today and upcoming, soonest first; then the
 * undated ones in the owner's list order. A todo's day is in its own time zone, else the owner's.
 */
const todos = (
  dashboard: Dashboard,
  { now, timeZone }: Clock,
  archived: readonly Ticket[],
): FrameToday['todos'] => {
  if (!viewOn('todos', sidebarLayout(dashboard.sidebar).off)) return [];

  const today = dayOf(now, timeZone);
  const open = (dashboard.todos ?? []).filter((todo) => !todo.completedAt);

  const dated = open
    .flatMap((todo) => (todo.dueAt ? [{ todo, at: Date.parse(todo.dueAt) }] : []))
    .sort((a, b) => a.at - b.at)
    .map(({ todo, at }) => {
      const due = dayOf(at, todo.timeZone ?? timeZone);

      return {
        id: todo.id,
        title: clip(todo.title, TITLE),
        due,
        overdue: due < today,
        done: false,
        ...todoDetails(todo, dashboard, archived, now),
      };
    });

  const undated = open
    .filter((todo) => !todo.dueAt)
    .map((todo) => ({
      id: todo.id,
      title: clip(todo.title, TITLE),
      overdue: false,
      done: false,
      ...todoDetails(todo, dashboard, archived, now),
    }));

  return [...dated, ...undated].slice(0, FRAME_LIMITS.todos);
};

const shown = (item: Ticket, now: number) => !isArchived(item) && !isSnoozed(item, now);

/**
 * The chat whose conversation the frame may show: one outside every project that Today lists,
 * as Working while it runs or in Needs you once it waits on the owner.
 */
export const frameChat = (dashboard: Dashboard, now: number, key: string) =>
  conversationsOf(dashboard).find(
    (item) =>
      item.key === key &&
      frameReadable(item) &&
      shown(item, now) &&
      (item.status === 'running' || needsOwner(item)),
  );

/** What's running, newest first, then the crons that run next, soonest first. */
const working = (dashboard: Dashboard, now: number, linked: LinkedNow): FrameToday['working'] => {
  const here = conversationsOf(dashboard)
    .filter((item) => shown(item, now) && item.status === 'running' && !needsOwner(item))
    .map((item) => ({
      at: item.updatedAt,
      work: {
        id: `agent:${item.key}`,
        title: clip(item.summary, TITLE),
        ...(isChat(item)
          ? {}
          : { ref: clip(item.key, TITLE), stage: stageNameOf(item, item.stage) }),
        running: true,
        ...(frameReadable(item) ? { chat: item.key } : {}),
      },
    }));

  const there = linkedOf(linked, now)
    .filter(({ item }) => item.status === 'running' && !needsOwner(item))
    .map(({ item, on, badge, chat }) => ({
      at: item.updatedAt,
      work: {
        id: `linked:${signature(`${on}\n${item.key}`)}`,
        title: clip(item.summary, TITLE),
        ...(item.kind === 'chat' ? {} : { ref: clip(item.key, TITLE) }),
        detail: clip(on, TITLE),
        running: true,
        ...(chat ? { chat } : {}),
        instance: badge,
      },
    }));

  const running = [...here, ...there]
    .sort((a, b) => b.at.localeCompare(a.at))
    .map(({ work }) => work);

  const scheduled = (dashboard.crons ?? [])
    .flatMap((cron) =>
      cron.enabled && cron.nextRunAt && Date.parse(cron.nextRunAt) > now
        ? [
            {
              id: `cron:${cron.id}`,
              title: clip(cron.name, TITLE),
              running: false,
              next: cron.nextRunAt,
            },
          ]
        : [],
    )
    .sort((a, b) => a.next.localeCompare(b.next));

  return [...running, ...scheduled].slice(0, FRAME_LIMITS.working);
};

/** The frame's Today, from the dashboard Visor already reads, the home's weather and Needs you. */
export const buildToday = (
  dashboard: Dashboard,
  weather: FrameWeather | undefined,
  needs: TodayNeed[],
  clock: Clock,
  linked: LinkedNow = [],
  /** The archived chats and tickets todos link, which the dashboard leaves out. */
  archived: readonly Ticket[] = [],
): FrameToday => {
  const next = tomorrow(dashboard, clock);

  return {
    ...(weather ? { weather } : {}),
    events: events(dashboard, clock),
    ...(next ? { tomorrow: next } : {}),
    todos: todos(dashboard, clock, archived),
    needs: needs.slice(0, FRAME_LIMITS.needs).map(({ need }) => need),
    needsCount: needs.length,
    working: working(dashboard, clock.now, linked),
  };
};
