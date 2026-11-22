import { PRESENCE_EVERY_MS, type PushPresence } from '@visor/shared/push';

// A page that closed or crashed stops counting once it misses two reports.
const FRESH_MS = PRESENCE_EVERY_MS * 2 + 5_000;
const MAX_PAGES = 32;

/** The open pages' last reports: which conversations are in view, and whether the desktop's in front. */
export const createPresence = (now = () => Date.now()) => {
  const pages = new Map<string, { at: number; report: PushPresence }>();

  const fresh = () => {
    const time = now();

    for (const [page, entry] of pages) if (time - entry.at > FRESH_MS) pages.delete(page);

    return [...pages.values()].map((entry) => entry.report);
  };

  return {
    report: (report: PushPresence) => {
      // A page showing nothing and not in front has nothing to keep.
      if (!report.conversation && !report.desktopFocused) {
        pages.delete(report.page);

        return;
      }

      if (!pages.has(report.page) && fresh().length >= MAX_PAGES) return;

      pages.set(report.page, { at: now(), report });
    },
    viewing: () => new Set(fresh().flatMap((report) => report.conversation ?? [])),
    desktopFocused: () => fresh().some((report) => report.desktopFocused),
  };
};
