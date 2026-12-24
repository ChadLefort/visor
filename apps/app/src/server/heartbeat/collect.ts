import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { HEARTBEAT_SOURCES } from '@visor/shared/crons/heartbeat';
import type { HeartbeatSettings, HeartbeatSource } from '@visor/shared/crons/heartbeat';
import type { GithubPulls } from '@visor/shared/github/github';

import { aroundToday } from '~/server/calendar/sources';
import type { CalendarSourcesReader } from '~/server/calendar/sources';

import { feedbackSignals } from './feedback';
import type { FeedbackSources } from './feedback';
import { calendarSignals, pullSignals, ticketSignals } from './signals';
import type { CalendarEvent, Signal } from './signals';
import type { Collected } from './task';

const MINUTE = 60_000;

export type HeartbeatSources = Omit<FeedbackSources, 'items'> & {
  /** Named as the workflow names their stages, since the heartbeat's report says them. */
  items: () => Promise<Ticket[]>;
  pulls: () => Promise<GithubPulls>;
  calendar: (start: Date, end: Date) => Promise<CalendarEvent[]>;
};

const PREFIXES: Record<HeartbeatSource, string[]> = {
  tickets: ['ticket:'],
  pulls: ['pull:', 'review:'],
  feedback: ['fix:'],
  calendar: ['calendar:'],
};

/**
 * Reads what the owner chose to watch. A meeting counts as news on the check before it starts, so
 * the calendar looks a beat ahead, plus a few minutes for a late check.
 */
export const createCollector =
  (sources: HeartbeatSources) =>
  async (settings: HeartbeatSettings, now: number): Promise<Collected> => {
    const lead = (settings.everyMinutes + 5) * MINUTE;
    let pulls: Promise<GithubPulls> | undefined;
    const readPulls = () => (pulls ??= sources.pulls());
    let items: Promise<Ticket[]> | undefined;
    const readItems = () => (items ??= sources.items());

    const reads: Record<HeartbeatSource, () => Promise<Signal[]>> = {
      tickets: async () =>
        ticketSignals(
          (await readItems()).filter((item) => !isChat(item)),
          now,
        ),
      pulls: async () => pullSignals(await readPulls()),
      feedback: async () => feedbackSignals(await readPulls(), { ...sources, items: readItems }),
      calendar: async () =>
        calendarSignals(await sources.calendar(new Date(now), new Date(now + lead)), now, lead),
    };

    const results = await Promise.allSettled(settings.sources.map((source) => reads[source]()));

    // Sources switched off keep what they'd seen too, so switching one back on isn't all news.
    const unwatched = HEARTBEAT_SOURCES.filter((source) => !settings.sources.includes(source));

    return {
      signals: results.flatMap((result) => (result.status === 'fulfilled' ? result.value : [])),
      unread: [
        ...settings.sources.filter((_, index) => results[index]?.status === 'rejected'),
        ...unwatched,
      ].flatMap((source) => PREFIXES[source]),
    };
  };

/**
 * Every Home Assistant calendar's timed events in a stretch, like the morning briefing's work and
 * personal ones, from the calendar sources read the Calendar uses. Visor's own events stay out, and a
 * calendar that can't be read fails the source so its news keeps.
 */
export const homeCalendar =
  (sources: Pick<CalendarSourcesReader, 'readAll'>) =>
  async (start: Date, end: Date): Promise<CalendarEvent[]> => {
    const { home, homeError } = await sources.readAll(aroundToday(start.getTime()));

    if (homeError) throw new Error(homeError);

    return home.flatMap(({ calendar, title, time }) =>
      time.kind === 'timed' &&
      Date.parse(time.end) >= start.getTime() &&
      Date.parse(time.start) < end.getTime()
        ? [{ calendar: calendar.id, summary: title, start: { dateTime: time.start } }]
        : [],
    );
  };
