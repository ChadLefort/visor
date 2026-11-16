import { isArchived } from '@visor/shared/archive';
import type { Dashboard } from '@visor/shared/dashboard';
import { fallbackNotice } from '@visor/shared/models/model-availability';
import {
  type CalendarNeed,
  calendarNeedPath,
  createReminderQueue,
  nextCalendarNeed,
} from '@visor/shared/needs-you-calendar';
import { newNotices, notificationUrl, taskNotices } from '@visor/shared/notices';
import type { PushNotice } from '@visor/shared/push';
import { repliedWhereAsked, type Ticket, type TicketStatus } from '@visor/shared/types';
import { sidebarLayout } from '@visor/shared/views';

import { machineTimeZone } from '@/server/chats/day-chats';
import { clip } from '@/server/chats/text';

const CHAT_BODY: Partial<Record<TicketStatus, string>> = {
  waiting: 'Replied',
  approval: 'Waiting for your approval',
  completed: 'Finished',
};

const chatNotice = (chat: Ticket): PushNotice => ({
  title: clip(chat.summary, 120),
  body: clip(
    chat.status === 'blocked'
      ? (chat.blocker ?? 'Needs you')
      : (chat.question ?? CHAT_BODY[chat.status] ?? 'Replied'),
    300,
  ),
  path: `/chat/${encodeURIComponent(chat.key)}`,
  tag: chat.key,
});

const NEED_TITLES: Record<CalendarNeed['kind'], (need: CalendarNeed) => string> = {
  event: (need) =>
    need.action === 'Now'
      ? `${need.title} is starting`
      : `${need.title} ${need.action.toLowerCase()}`,
  todo: (need) => `${need.title} is due`,
};

const needNotice = (need: CalendarNeed): PushNotice => ({
  title: clip(NEED_TITLES[need.kind](need), 120),
  body: clip(`${need.label} · ${need.reason}`, 300),
  path: calendarNeedPath(need.target),
  tag: need.id,
});

const calendarInput = (dashboard: Dashboard, now: number) => ({
  sources: dashboard.upcoming,
  todos: dashboard.todos,
  now,
  timeZone: machineTimeZone(),
  off: sidebarLayout(dashboard.sidebar).off,
});

/** When the next event or to-do comes due for a notice, so a poll with nothing new reads again then. */
export const nextNotice = (dashboard: Dashboard, now: number) =>
  nextCalendarNeed(calendarInput(dashboard, now));

// Events and to-dos already notified, so one that leaves and comes back, as when Home Assistant
// can't be read for a moment, isn't news again. Synced ones a linked instance holds for the leader
// wait in the queue.
const createReminderWatch = () => {
  const reminded = new Set<string>();
  const queue = createReminderQueue();

  return (dashboard: Dashboard, now: number) => {
    const due = queue(calendarInput(dashboard, now), dashboard.reminderNotices);

    const fresh = due.filter((need) => !reminded.has(need.id)).map(needNotice);

    for (const need of due) reminded.add(need.id);

    for (const id of reminded) if (reminded.size > 500) reminded.delete(id);

    return fresh;
  };
};

// Something that ran on the default model, or stopped, says so once for each model and reason; the
// same fallback on every run after is old news.
const createFallbackWatch = () => {
  const told = new Set<string>();

  return (dashboard: Dashboard) => {
    const notices = (dashboard.modelAvailability?.fallbacks ?? []).map(fallbackNotice);
    const fresh = notices.filter((notice) => !told.has(notice.id));

    for (const notice of notices) told.add(notice.id);

    for (const id of told) if (told.size > 500) told.delete(id);

    return fresh.map(({ id, title, body, path }): PushNotice => ({
      title: clip(title, 120),
      body: clip(body, 300),
      path,
      tag: id.slice(0, 200),
    }));
  };
};

/** A chat's status at the last look, and whether its finished reply was left to where it was asked. */
type ChatLook = { status: TicketStatus; heard: boolean };

/**
 * Whether a chat's reply is news: it stopped working, or a reply left to where the owner asked
 * turned out not to reach them there. One that's on its way or out needs no push, and `heard`
 * remembers it so a failure to deliver it is news later.
 */
const chatReply = (before: ChatLook | undefined, chat: Ticket) => {
  const ended = before?.status === 'running' && !['running', 'stopped'].includes(chat.status);
  const heard = chat.status !== 'running' && repliedWhereAsked(chat);
  const held = heard && (ended || before?.heard === true);
  const missed = before?.heard === true && !heard && chat.status !== 'running';

  return { look: { status: chat.status, heard: held }, news: (ended && !heard) || missed };
};

/**
 * Turns each dashboard into the notices that are new since the last one: events about to start,
 * to-dos that came due, tickets that need the owner or finished, chats that stopped working, unless
 * their reply went to the owner where they asked, and runs that fell back to the default model or
 * stopped because their model can't run. A chat another linked instance asked for stays quiet.
 * The first dashboard only sets the baseline. Reminders the dashboard says the leader fires for
 * synced to-dos and events wait.
 * `quiet` conversations, like a chat on Discord or one the owner has in view, are taken as seen.
 */
export const createNoticeWatch = () => {
  const seen = new Set<string>();
  const remind = createReminderWatch();
  const fellBack = createFallbackWatch();
  const chats = new Map<string, ChatLook>();
  let started = false;

  return (dashboard: Dashboard, quiet: ReadonlySet<string>, now = Date.now()): PushNotice[] => {
    const reminders = remind(dashboard, now);
    const fallbacks = fellBack(dashboard);

    const tickets = newNotices(seen, taskNotices(dashboard, now))
      .filter((notice) => !quiet.has(notice.target.ticket))
      .map((notice) => ({
        title: clip(notice.title, 120),
        body: clip(notice.detail, 300),
        path: notificationUrl(notice.target),
        tag: notice.id,
      }));

    const current = dashboard.chats ?? [];

    const looks = current.map((chat) => ({ chat, ...chatReply(chats.get(chat.key), chat) }));

    // A chat another instance asked for answers to the chat that asked, which says so there.
    const replies = looks.flatMap(({ chat, news }) =>
      !news || quiet.has(chat.key) || isArchived(chat) || chat.linkedFrom || chat.runOf
        ? []
        : [chatNotice(chat)],
    );

    chats.clear();

    for (const { chat, look } of looks) chats.set(chat.key, look);

    const first = !started;

    started = true;

    return first ? [] : [...reminders, ...fallbacks, ...tickets, ...replies];
  };
};
