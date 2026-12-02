import { getLogger } from '@logtape/logtape';
import { isArchived } from '@visor/shared/archive';
import type { Dashboard } from '@visor/shared/dashboard';
import { fallbackNotice } from '@visor/shared/models/model-availability';
import {
  calendarInput,
  calendarNeedPath,
  createReminderQueue,
  isReminderPath,
  nextCalendarNeed,
} from '@visor/shared/needs-you-calendar';
import type { CalendarNeed } from '@visor/shared/needs-you-calendar';
import { waitingWords } from '@visor/shared/needs-you-words';
import { newNotices, notificationUrl, taskNotices } from '@visor/shared/notices';
import type { PushNotice } from '@visor/shared/push';
import { repliedWhereAsked } from '@visor/shared/types';
import type { Ticket, TicketStatus } from '@visor/shared/types';

import { machineTimeZone } from '~/server/chats/day-chats';
import { clip } from '~/server/chats/text';

const logger = getLogger(['visor', 'push', 'notices']);

export const chatNoticePath = (key: string) => `/chat/${encodeURIComponent(key)}`;

// oxlint-disable-next-line visor/comments
// The desktop app shows its own Visor's ticket news and reminders itself (useNotifications).
export const shownOnDesktop = (path: string) =>
  path.startsWith('/development/') || isReminderPath(path);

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
    const due = queue(calendarNow(dashboard, now), dashboard.reminderNotices);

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
};
