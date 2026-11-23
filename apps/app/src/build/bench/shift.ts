import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import type { Browser, BrowserContext, Page, Route } from 'playwright';
import * as z from 'zod/mini';

import { benchChrome, benchContext } from './browser';
import { measured, type Metric } from './metrics';
import {
  type Part,
  SHIFT_PAGES,
  type ShiftPage,
  type Size,
  SIZES,
  type Visit,
  VISITS,
} from './shift-pages';

// What a page shows before its data arrives: everything but the session and settings reads, which
// the startup screen waits for before any page renders.
const STARTUP_READS = new Set(['/api/settings', '/api/session']);

const APP_SELECTOR = '.app-shell, .settings-page';
const BUSY_SELECTOR = '[aria-busy="true"], .bone';

// Added before the app's code: every layout shift with the elements it moved, and when the DOM
// last changed.
const SHIFT_PROBE = `(() => {
  const probe = (window.__shiftProbe = { shifts: [], lastMutation: 0 });
  const describe = (node) => {
    if (!(node instanceof Element)) return 'text';
    const classes = typeof node.className === 'string' ? node.className.trim().split(/\\s+/).filter(Boolean).slice(0, 2) : [];
    return [node.tagName.toLowerCase(), ...classes].join('.');
  };
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries())
      if (!entry.hadRecentInput)
        probe.shifts.push({
          value: entry.value,
          at: Math.round(entry.startTime),
          sources: [...new Set((entry.sources || []).map(({ node }) => describe(node)))],
        });
  }).observe({ type: 'layout-shift', buffered: true });
  new MutationObserver(() => {
    probe.lastMutation = performance.now();
  }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
})();`;

const BoxSchema = z.object({
  left: z.number(),
  top: z.number(),
  width: z.number(),
  height: z.number(),
});

export type Box = z.infer<typeof BoxSchema>;

const SnapshotSchema = z.object({
  boxes: z.record(z.string(), z.nullable(BoxSchema)),
  rows: z.nullable(z.number()),
  bones: z.number(),
  at: z.number(),
});

export type Snapshot = z.infer<typeof SnapshotSchema>;

const ShiftsSchema = z.array(
  z.object({ value: z.number(), at: z.number(), sources: z.array(z.string()) }),
);

export type LayoutShift = z.infer<typeof ShiftsSchema>[number];

export type PageShift = {
  page: string;
  size: Size['name'];
  visit: Visit;
  /** The window's height, below which a part's move is out of sight. */
  height: number;
  url: string;
  loading: Snapshot;
  loaded: Snapshot;
  shifts: LayoutShift[];
  /** The page's own layout shift, from its first paint until it settled with its data. */
  total: number;
  /** The part of it from before the data was let through: the page shifting while it loads. */
  whileLoading: number;
  /** The loaded state still showed bones or a busy region when the deadline passed. */
  unsettled: boolean;
};

/** Each part's selector in one state; `selector@n` takes the nth match, counted from 0. */
const selectors = (parts: Record<string, Part>, state: 'loading' | 'loaded') =>
  Object.fromEntries(
    Object.entries(parts).map(([name, part]) => [
      name,
      typeof part === 'string' ? part : part[state],
    ]),
  );

const snapshot = async (page: Page, shiftPage: ShiftPage, state: 'loading' | 'loaded') =>
  SnapshotSchema.parse(
    await page.evaluate(
      ({ parts, rows, busy }) => {
        const find = (selector: string) => {
          const [query, nth] = selector.split('@');

          return nth === undefined
            ? document.querySelector(query)
            : document.querySelectorAll(query)[Number(nth)];
        };

        const boxes: Record<string, Box | null> = {};

        for (const [name, selector] of Object.entries(parts)) {
          const box = find(selector)?.getBoundingClientRect();

          boxes[name] =
            box && (box.width || box.height)
              ? {
                  left: Math.round(box.left),
                  top: Math.round(box.top),
                  width: Math.round(box.width),
                  height: Math.round(box.height),
                }
              : null;
        }

        return {
          boxes,
          rows: rows === undefined ? null : document.querySelectorAll(rows).length,
          bones: document.querySelectorAll(busy).length,
          at: performance.now(),
        };
      },
      {
        parts: selectors(shiftPage.parts, state),
        rows: shiftPage.rows?.[state],
        busy: BUSY_SELECTOR,
      },
    ),
  );

/** Waits until `ready` holds and the DOM has been still for `quiet` ms, or the deadline passes. */
const still = async (page: Page, ready: string, quiet: number, timeout: number) => {
  const deadline = performance.now() + timeout;

  while (performance.now() < deadline) {
    const { ok, idle } = z
      .object({ ok: z.boolean(), idle: z.number() })
      .parse(
        await page.evaluate(
          `({ ok: ${ready}, idle: performance.now() - window.__shiftProbe.lastMutation })`,
        ),
      );

    if (ok && idle > quiet) return true;

    await Bun.sleep(100);
  }

  return false;
};

const present = (selector: string) =>
  `Boolean(document.querySelector(${JSON.stringify(selector)}))`;

/** Holds the page's data reads until `release` lets them all through at once. */
const holdData = async (page: Page, hold: RegExp | undefined) => {
  const waiting: (() => void)[] = [];
  let holding = true;

  await page.route(
    (url) =>
      url.pathname.startsWith('/api/') &&
      !STARTUP_READS.has(url.pathname) &&
      (!hold || hold.test(url.pathname)),
    async (route: Route) => {
      if (holding) await new Promise<void>((resolve) => waiting.push(resolve));

      // The page may have closed meanwhile.
      await route.continue().catch(() => {});
    },
  );

  return () => {
    holding = false;
    waiting.splice(0).forEach((resolve) => resolve());
  };
};

type MeasureOptions = { screenshots?: string };

/** Waits until the page shows and nothing on it is busy. */
const settledPage = (page: Page, shiftPage: ShiftPage) =>
  still(
    page,
    `${present(shiftPage.ready ?? APP_SELECTOR)} && !${present(BUSY_SELECTOR)}`,
    1200,
    20_000,
  );

/** Visits `url` once with nothing held, so the app records the shapes it remembers. */
const warmUp = async (context: BrowserContext, shiftPage: ShiftPage, url: string) => {
  const page = await context.newPage();

  try {
    await page.addInitScript(SHIFT_PROBE);
    await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
    await settledPage(page, shiftPage);
  } finally {
    await page.close();
  }
};

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export const screenshotPath = (
  directory: string,
  page: string,
  size: string,
  visit: Visit,
  state: string,
) => join(directory, `${slug(page)}-${size}-${visit === 'return' ? 'return-' : ''}${state}.png`);

/**
 * Opens `url` at `size` with the page's data held back, records its parts once the loading state
 * is still, lets the data through, and records them again once the page has settled. A return
 * visit first opens the page once in the same browser, with nothing held.
 */
export const measurePage = async (
  browser: Browser,
  shiftPage: ShiftPage,
  url: string,
  size: Size,
  visit: Visit,
  { screenshots }: MeasureOptions = {},
): Promise<PageShift> => {
  const context = await benchContext(browser, {
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.phone ? 2 : 1,
    isMobile: size.phone,
    hasTouch: size.phone,
  });

  try {
    if (visit === 'return') await warmUp(context, shiftPage, url);

    const page = await context.newPage();
    const release = await holdData(page, shiftPage.hold);

    const shot = (state: string) =>
      screenshots
        ? page.screenshot({
            path: screenshotPath(screenshots, shiftPage.name, size.name, visit, state),
          })
        : undefined;

    await page.addInitScript(SHIFT_PROBE);
    await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
    await still(page, present(shiftPage.ready ?? APP_SELECTOR), 600, 15_000);

    const loading = await snapshot(page, shiftPage, 'loading');

    await shot('loading');
    release();

    const settled = await settledPage(page, shiftPage);

    const loaded = await snapshot(page, shiftPage, 'loaded');

    await shot('loaded');

    const shifts = ShiftsSchema.parse(await page.evaluate('window.__shiftProbe.shifts'));

    const sum = (list: LayoutShift[]) => list.reduce((total, { value }) => total + value, 0);

    return {
      page: shiftPage.name,
      size: size.name,
      visit,
      height: size.height,
      url,
      loading,
      loaded,
      shifts,
      total: sum(shifts),
      whileLoading: sum(shifts.filter(({ at }) => at <= loading.at)),
      unsettled: !settled,
    };
  } finally {
    await context.close();
  }
};

/** A part that moved or changed size by more than a pixel, or showed only once loaded. */
export const outOfPlace = (loading: Box | null | undefined, loaded: Box | null | undefined) => {
  if (!loaded) return false;

  if (!loading) return true;

  return (['left', 'top', 'width', 'height'] as const).some(
    (side) => Math.abs(loaded[side] - loading[side]) > 1,
  );
};

export const partsOutOfPlace = ({ loading, loaded }: Pick<PageShift, 'loading' | 'loaded'>) =>
  Object.keys(loaded.boxes).filter((name) => outOfPlace(loading.boxes[name], loaded.boxes[name]));

/**
 * How far the part that jumped furthest moved, in CSS pixels, among those in sight while loading:
 * what someone watching the page sees, where a block that only grows past the fold moves nothing.
 */
export const largestMove = ({ loading, loaded, height }: PageShift) =>
  Math.max(
    0,
    ...Object.entries(loading.boxes).map(([name, before]) => {
      const after = loaded.boxes[name];

      return before && after && before.top < height
        ? Math.max(Math.abs(after.left - before.left), Math.abs(after.top - before.top))
        : 0;
    }),
  );

const DashboardSchema = z.object({
  chats: z.array(z.object({ key: z.string() })),
  projects: z.optional(z.array(z.object({ path: z.string() }))),
});

export type DemoDashboard = z.infer<typeof DashboardSchema>;

/** The demo's dashboard, for the pages whose paths hold a key it makes up as it seeds. */
const demoDashboard = async (origin: string) => {
  const response = await fetch(`${origin}/api/dashboard`, {
    headers: { origin, 'sec-fetch-site': 'same-origin' },
  });

  if (!response.ok) throw new Error(`GET /api/dashboard answered ${response.status}.`);

  return DashboardSchema.parse(await response.json());
};

export const pagePath = (shiftPage: ShiftPage, dashboard: DemoDashboard) =>
  typeof shiftPage.path === 'string' ? shiftPage.path : shiftPage.path(dashboard);

type RunOptions = MeasureOptions & {
  pages?: readonly ShiftPage[];
  sizes?: readonly Size[];
  visits?: readonly Visit[];
  progress?: (message: string) => void;
};

/** Every page at every size, first and return visits, one page at a time. */
export const measurePages = async (
  origin: string,
  {
    pages = SHIFT_PAGES,
    sizes = SIZES,
    visits = VISITS,
    progress = () => {},
    ...options
  }: RunOptions = {},
) => {
  const browser = await benchChrome();
  const dashboard = await demoDashboard(origin);
  const results: PageShift[] = [];
  const missing: string[] = [];

  if (options.screenshots) await mkdir(options.screenshots, { recursive: true });

  for (const shiftPage of pages) {
    const path = pagePath(shiftPage, dashboard);

    if (path === undefined) {
      missing.push(shiftPage.name);
      continue;
    }

    // A page's sizes load side by side, each in its own context, which keeps a full run short. Its
    // visits take turns, so a warm-up never loads beside a measured visit.
    for (const visit of visits) {
      const sized = await Promise.all(
        sizes.map((size) => measurePage(browser, shiftPage, origin + path, size, visit, options)),
      );

      results.push(...sized);
      progress(
        `shift: ${shiftPage.name} ${visit} visit ${sized.map(({ size, total }) => `${size} ${total.toFixed(3)}`).join(', ')}`,
      );
    }
  }

  return { results, missing };
};

/** The bench's shift group: each page's layout shift at each size and visit, and how many parts moved. */
export const measureShift = async (origin: string): Promise<Metric[]> => {
  const { results, missing } = await measurePages(origin);

  if (missing.length) throw new Error(`The demo has nothing to show for ${missing.join(', ')}.`);

  return results.flatMap((result) => {
    const shiftPage = SHIFT_PAGES.find(({ name }) => name === result.page);
    const name = `shift: ${result.page} ${result.size} ${result.visit} visit`;

    return [
      measured('shift', name, result.total, shiftPage?.budget[result.visit][result.size]),
      measured('parts moved', `${name} parts moved`, partsOutOfPlace(result).length),
    ];
  });
};
