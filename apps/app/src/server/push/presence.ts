import { PRESENCE_EVERY_MS } from '@visor/shared/notifications/push';
import type { PushPresence } from '@visor/shared/notifications/push';

// A page that closed or crashed stops counting once it misses two reports.
const FRESH_MS = PRESENCE_EVERY_MS * 2 + 5000;
// oxlint-disable-next-line visor/comments -- how browsers treat hidden pages
// Browsers slow a hidden page's timers to once a minute, and it still shows notifications.
const ALERTS_MS = 3 * 60_000;
const MAX_PAGES = 32;

type Entry = { at: number; report: PushPresence };

export const createPresence = (now = () => Date.now()) => {
  const pages = new Map<string, Entry>();

  const isViewing = ({ at, report }: Entry) =>
    report.conversation !== undefined && now() - at <= FRESH_MS;

  const showsAlerts = ({ at, report }: Entry) => report.alerts === true && now() - at <= ALERTS_MS;

  const fresh = () => {
    for (const [page, entry] of pages) {
      if (!isViewing(entry) && !showsAlerts(entry)) pages.delete(page);
    }

    return [...pages.values()];
  };

  return {
    report: (report: PushPresence) => {
      if (!report.conversation && !report.alerts) {
        pages.delete(report.page);

        return;
      }

      if (!pages.has(report.page) && fresh().length >= MAX_PAGES) return;

      pages.set(report.page, { at: now(), report });
    },
    viewing: () =>
      new Set(
        fresh()
          .filter(isViewing)
          .flatMap(({ report }) => report.conversation ?? []),
      ),
    isInFront: (page: string) =>
      fresh().some((entry) => entry.report.page === page && isViewing(entry)),
    showsAlerts: () => fresh().some(showsAlerts),
  };
};
