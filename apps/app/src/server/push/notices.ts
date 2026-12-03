import { getLogger } from '@logtape/logtape';
import { isArchived } from '@visor/shared/chats/archive';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { fallbackNotice } from '@visor/shared/models/model-availability';
import {
  calendarInput,
  calendarNeedPath,
  calendarNeeds,
  createReminderQueue,
  nextCalendarNeed,
} from '@visor/shared/needs-you/needs-you-calendar';
import type { CalendarNeed } from '@visor/shared/needs-you/needs-you-calendar';
import { waitingWords } from '@visor/shared/needs-you/needs-you-words';
import { newNotices, notificationUrl, taskNotices } from '@visor/shared/notifications/notices';
import type { PushNotice } from '@visor/shared/notifications/push';
import { repliedWhereAsked } from '@visor/shared/types';
import type { Ticket, TicketStatus } from '@visor/shared/types';

import { machineTimeZone } from '~/server/chats/day-chats';
import { clip } from '~/server/chats/text';

const logger = getLogger(['visor', 'push', 'notices']);

export const chatNoticePath = (key: string) => `/chat/${encodeURIComponent(key)}`;

const chatNotice = (chat: Ticket): PushNotice => ({
  title: clip(chat.summary, 120),
  body: clip(waitingWords(chat), 300),
  path: chatNoticePath(chat.key),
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

const calendarNow = (dashboard: Dashboard, now: number) =>
  calendarInput(dashboard, { now, timeZone: machineTimeZone() });

/** When the next event or todo comes due for a notice, so a poll with nothing new reads again then. */
export const nextNotice = (dashboard: Dashboard, now: number) =>
  nextCalendarNeed(calendarNow(dashboard, now));

// Events and todos already notified, so one that leaves and comes back, as when Home Assistant
// can't be read for a moment, isn't news again. Synced ones a linked instance holds for the leader
// wait in the queue.
const createReminderWatch = () => {
  const reminded = new Set<string>();
  const queue = createReminderQueue();

  return (dashboard: Dashboard, now: number) => {
    const calendar = calendarNow(dashboard, now);
    const due = queue(calendar, dashboard.reminderNotices);

    const fresh = due.filter((need) => !reminded.has(need.id)).map(needNotice);

    for (const need of due) reminded.add(need.id);

    for (const id of reminded) if (reminded.size > 500) reminded.delete(id);

    // oxlint-disable-next-line visor/comments
    // A reminder notifies only near its time, but it still applies while it's in Needs you.
    return { fresh, live: calendarNeeds(calendar).map((need) => need.id) };
  };
};

// Something that ran on the default model, or stopped, says so once for each model and reason; the
// same fallback on every run after is old news.
const fallbackTag = (id: string) => id.slice(0, 200);

const createFallbackWatch = () => {
  const told = new Set<string>();

  return (dashboard: Dashboard) => {
    const notices = (dashboard.modelAvailability?.fallbacks ?? []).map(fallbackNotice);
    const fresh = notices.filter((notice) => !told.has(notice.id));

    for (const notice of notices) told.add(notice.id);

    for (const id of told) if (told.size > 500) told.delete(id);

    return {
      fresh: fresh.map(({ id, title, body, path }): PushNotice => ({
        title: clip(title, 120),
        body: clip(body, 300),
        path,
        tag: fallbackTag(id),
      })),
      live: notices.map((notice) => fallbackTag(notice.id)),
    };
  };
};

const onIt = (quiet: ReadonlySet<string>, key: string) => {
  if (!quiet.has(key)) return false;

  logger.info('News of {key} sent no notification: the owner is on it already.', { key });

  return true;
};

type ChatLook = { status: TicketStatus; heard: boolean };

const chatReply = (before: ChatLook | undefined, chat: Ticket) => {
  const ended = before?.status === 'running' && !['running', 'stopped'].includes(chat.status);
  const heard = chat.status !== 'running' && repliedWhereAsked(chat);
  const held = heard && (ended || before?.heard === true);
  const missed = before?.heard === true && !heard && chat.status !== 'running';

  return { look: { status: chat.status, heard: held }, news: (ended && !heard) || missed };
};

// oxlint-disable-next-line visor/comments
// What still applies of what the watch could have notified: a ticket's need while it's pending, a
// reminder while it's due, a fallback while it stands, and a chat's reply until the owner opens
// it or writes again. What the owner has in view no longer needs a notice.
const stillApplies = (
  dashboard: Dashboard,
  quiet: ReadonlySet<string>,
  pending: ReturnType<typeof taskNotices>,
  other: string[],
) =>
  new Set([
    ...pending.flatMap((notice) => (quiet.has(notice.target.ticket) ? [] : [notice.id])),
    ...(dashboard.chats ?? []).flatMap((chat) =>
      chat.status === 'running' || isArchived(chat) || quiet.has(chat.key) ? [] : [chat.key],
    ),
    ...other,
  ]);

export const createNoticeWatch = () => {
  const seen = new Set<string>();
  const remind = createReminderWatch();
  const fellBack = createFallbackWatch();
  const chats = new Map<string, ChatLook>();
  let started = false;
  let live = new Set<string>();

  const look = (
    dashboard: Dashboard,
    quiet: ReadonlySet<string>,
    now = Date.now(),
  ): PushNotice[] => {
    const { fresh: reminders, live: due } = remind(dashboard, now);
    const { fresh: fallbacks, live: standing } = fellBack(dashboard);
    const pending = taskNotices(dashboard, now);

    live = stillApplies(dashboard, quiet, pending, [...due, ...standing]);

    const tickets = newNotices(seen, pending)
      .filter((notice) => !onIt(quiet, notice.target.ticket))
      .map((notice) => ({
        title: clip(notice.title, 120),
        body: clip(notice.detail, 300),
        path: notificationUrl(notice.target),
        tag: notice.id,
      }));

    const current = dashboard.chats ?? [];

    const looks = current.map((chat) => ({ chat, ...chatReply(chats.get(chat.key), chat) }));

    const replies = looks.flatMap(({ chat, news }) => {
      if (!news || isArchived(chat) || chat.linkedFrom || chat.runOf || onIt(quiet, chat.key)) {
        return [];
      }

      return [chatNotice(chat)];
    });

    chats.clear();

    for (const { chat, look } of looks) chats.set(chat.key, look);

    const first = !started;

    started = true;

    return first ? [] : [...reminders, ...fallbacks, ...tickets, ...replies];
  };

  return Object.assign(look, { live: (): ReadonlySet<string> => live });
};
