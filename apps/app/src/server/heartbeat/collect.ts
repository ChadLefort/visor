import type { GithubPulls } from '@visor/shared/github';
import {
  HEARTBEAT_SOURCES,
  type HeartbeatSettings,
  type HeartbeatSource,
} from '@visor/shared/heartbeat';
import type { Ticket } from '@visor/shared/types';

import { aroundToday, type CalendarSourcesReader } from '~/server/calendar/sources';

import { feedbackSignals, type FeedbackSources } from './feedback';
import {
  type CalendarEvent,
  calendarSignals,
  pullSignals,
  type Signal,
  ticketSignals,
} from './signals';
import type { Collected } from './task';

const MINUTE = 60_000;

export type HeartbeatSources = FeedbackSources & {
  /** Named as the workflow names their stages, since the heartbeat's report says them. */
  tickets: () => Promise<Ticket[]>;
  pulls: () => Promise<GithubPulls>;
  /** Every calendar's events that start between two times. */
  calendar: (start: Date, end: Date) => Promise<CalendarEvent[]>;
};

/** The ids each source's news starts with, so a source that failed keeps its news as it was. */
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
    // Read once for both sources that use them.
    let pulls: Promise<GithubPulls> | undefined;
    const readPulls = () => (pulls ??= sources.pulls());

    const reads: Record<HeartbeatSource, () => Promise<Signal[]>> = {
      tickets: async () => ticketSignals(await sources.tickets(), now),
      pulls: async () => pullSignals(await readPulls()),
      feedback: async () => feedbackSignals(await readPulls(), sources),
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
