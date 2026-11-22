import {
  PANE_CHECK_PATH,
  PANE_SEEN_KEEP_MS,
  PaneNonceSchema,
  type PaneSeenSchema,
} from '@visor/shared/browser-pane-relay';
import type * as z from 'zod/mini';

export type PaneSeen = z.output<typeof PaneSeenSchema>;

const MAX_BURNED = 256;
const MAX_REPORTING = 16;
const MAX_DETAIL = 16_384;

// Electrobun's will-navigate detail is JSON text, `{ "url": ..., "allowed": ... }`, and a page can forge it.
const checkedNonce = (home: string, detail: unknown) => {
  if (typeof detail !== 'string' || detail.length > MAX_DETAIL) return;

  try {
    const parsed: unknown = JSON.parse(detail);

    if (!parsed || typeof parsed !== 'object' || !('url' in parsed)) return;

    if (typeof parsed.url !== 'string') return;

    const url = new URL(parsed.url);
    const prefix = `${PANE_CHECK_PATH}/`;

    if (url.origin !== home || !url.pathname.startsWith(prefix)) return;

    const nonce = PaneNonceSchema.safeParse(url.pathname.slice(prefix.length));

    return nonce.success ? nonce.data : undefined;
  } catch {
    return undefined;
  }
};

// The nonces seen in the last PANE_SEEN_KEEP_MS. One is never forgotten early to make room.
const createBurned = (now: () => number) => {
  const seen = new Map<string, number>();

  return {
    has: (nonce: string) => {
      for (const [old, at] of seen) {
        if (now() - at < PANE_SEEN_KEEP_MS) break;

        seen.delete(old);
      }

      return seen.has(nonce);
    },
    full: () => seen.size >= MAX_BURNED,
    burn: (nonce: string) => seen.set(nonce, now()),
  };
};

// Reports don't wait for each other, since the host has already picked the first view.
const createReporter = (report: (seen: PaneSeen) => Promise<void>) => {
  let reporting = 0;

  return {
    busy: () => reporting >= MAX_REPORTING,
    send: (seen: PaneSeen) => {
      reporting += 1;
      void report(seen)
        .catch(() => {})
        .finally(() => {
          reporting -= 1;
        });
    },
  };
};

/**
 * The views the window has made and the check addresses they try. Only the first view a nonce is
 * seen from is reported, with the partition the view was made with.
 */
export const createPaneViews = ({
  home,
  report,
  now,
}: {
  home: string;
  report: (seen: PaneSeen) => Promise<void>;
  now: () => number;
}) => {
  const partitions = new Map<number, string | null>();
  const burned = createBurned(now);
  const reporter = createReporter(report);
  let quietUntil = 0;

  return {
    created: ({ id, partition }: { id: number; partition?: string | null }) => {
      partitions.set(id, partition ?? null);
    },
    navigating: (id: number, detail: unknown) => {
      const nonce = checkedNonce(home, detail);

      if (!nonce || burned.has(nonce)) return;

      // A full list or too many reports drops the sighting, and the host stays quiet past the
      // backend's wait, so a flood can only make panes go missing.
      if (burned.full() || reporter.busy()) {
        quietUntil = now() + PANE_SEEN_KEEP_MS;

        return;
      }

      burned.burn(nonce);

      if (now() >= quietUntil)
        reporter.send({ nonce, view: id, partition: partitions.get(id) ?? null });
    },
  };
};
