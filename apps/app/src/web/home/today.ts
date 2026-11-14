import type { Cron } from '@visor/shared/crons';
import type { Dashboard } from '@visor/shared/dashboard';
import { todayEvents } from '@visor/shared/needs-you-calendar';
import type { Ticket } from '@visor/shared/types';
import type { ITEM_PATHS } from '@visor/shared/web-shell';

import { useArchivedLookup } from '@/web/archive/archive';
import { chatView } from '@/web/router/workspace-state';
import { browserTimeZone } from '@/web/shared/time-zone';
import { useNow } from '@/web/shared/useNow';
import { useViewsOff } from '@/web/views/useViews';

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

/** A cron that ran today, its chat, and the view that chat opens in. */
export type FinishedCron = {
  cron: Cron;
  chat: Ticket;
  at: string;
  view: keyof typeof ITEM_PATHS;
};

// Each cron's latest run today.
const todayRuns = (dashboard: Dashboard | undefined, now: number) =>
  (dashboard?.crons ?? []).flatMap((cron) => {
    const run = cron.runs.find(
      (item) => item.status === 'started' && item.chat && sameDay(Date.parse(item.at), now),
    );

    return run?.chat ? [{ cron, run, key: run.chat }] : [];
  });

// Each cron's latest run today whose chat has stopped working, the latest first. A clean run's
// chat has archived, so it's among `archived`.
const finishedCrons = (
  dashboard: Dashboard | undefined,
  runs: ReturnType<typeof todayRuns>,
  archived: readonly Ticket[],
): FinishedCron[] => {
  const chats = new Map([...archived, ...(dashboard?.chats ?? [])].map((chat) => [chat.key, chat]));

  return runs
    .flatMap(({ cron, run, key }) => {
      const chat = chats.get(key);

      return chat && chat.status !== 'running'
        ? [{ cron, chat, at: run.at, view: chatView(dashboard, chat.key, undefined, chat) }]
        : [];
    })
    .sort((a, b) => b.at.localeCompare(a.at));
};

/** What's left of today on the calendar, the next meeting, and the crons that already ran. */
export const useToday = (dashboard: Dashboard | undefined) => {
  const now = useNow();
  const runs = todayRuns(dashboard, now);

  const archived = useArchivedLookup(
    dashboard,
    runs.map((run) => run.key),
  );

  const events = todayEvents({
    sources: dashboard?.upcoming,
    now,
    timeZone: browserTimeZone(),
    off: useViewsOff(),
  });

  return {
    events,
    // Home Assistant's or Google's first read still going: nothing yet isn't a free day.
    loading: dashboard?.upcoming?.reading === true,
    next: events.find((event) => event.start !== undefined && event.start > now),
    crons: finishedCrons(dashboard, runs, archived),
  };
};
