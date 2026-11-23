import { dashboardEventsPath } from '@visor/shared/transport';
import { chromeExecutable } from '@visor/testing/chrome';
import { ticketPath } from '@visor/ui/api';
import {
  type Browser,
  type BrowserContextOptions,
  type CDPSession,
  chromium,
  errors,
  type Page,
} from 'playwright';
import * as z from 'zod/mini';

import { moveClock } from '@/demo/clock';

import { PAGES } from './build';
import { measured, median, type Metric } from './metrics';
import { ownCleanup } from './process';
import { post, recordEvents } from './server';

// Five loads keep one slow run from dominating the median.
const LOAD_RUNS = 5;

// Runs stay sequential so they don't slow each other down.
const repeat = async <T>(times: number, measureOnce: () => Promise<T>) => {
  const results: T[] = [];

  for (let run = 0; run < times; run += 1) results.push(await measureOnce());

  return results;
};

const medians = async <T extends Record<string, number>>(
  runs: number,
  measureOnce: () => Promise<T>,
) => {
  const results = await repeat(runs, measureOnce);

  return (key: keyof T) => median(results.map((result) => result[key]));
};

// Added to the bench's pages only, before any of the app's code. React reports each commit to the
// DevTools hook, production builds included, so a stand-in hook counts them.
const PROBE = `(() => {
  const probe = (window.__benchProbe = { lcp: 0, blocking: 0, lastMutation: 0, commits: 0 });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) probe.blocking += Math.max(0, entry.duration - 50);
  }).observe({ type: 'longtask', buffered: true });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) probe.lcp = entry.startTime;
  }).observe({ type: 'largest-contentful-paint', buffered: true });
  new MutationObserver(() => {
    probe.lastMutation = performance.now();
  }).observe(document, { subtree: true, childList: true, characterData: true });
  let renderers = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    isDisabled: false,
    supportsFiber: true,
    renderers: new Map(),
    inject: () => (renderers += 1),
    onCommitFiberRoot: () => {
      probe.commits += 1;
    },
    onCommitFiberUnmount: () => {},
    onPostCommitFiberRoot: () => {},
    onScheduleFiberRoot: () => {},
    checkDCE: () => {},
  };
})();`;

const ProbeSchema = z.object({
  lcp: z.number(),
  blocking: z.number(),
  lastMutation: z.number(),
  commits: z.number(),
  now: z.number(),
});

const MetricsSchema = z.object({
  metrics: z.array(z.object({ name: z.string(), value: z.number() })),
});

/** A page the bench measures, with the DevTools session that reads Chrome's own metrics. */
type Settled = { page: Page; session: CDPSession; close: () => Promise<void> };

const readProbe = async (page: Page) =>
  ProbeSchema.parse(await page.evaluate('({ ...window.__benchProbe, now: performance.now() })'));

const chromeMetrics = async (session: CDPSession) => {
  const { metrics } = MetricsSchema.parse(await session.send('Performance.getMetrics'));

  return Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
};

const APP_SELECTOR = '.app-shell, .settings-page';

/** Waits until the app has rendered and the DOM has been quiet for `quiet` ms. */
const settled = async (page: Page, url: string, timeout: number, quiet = 1000) => {
  const deadline = performance.now() + timeout;
  let rendered = false;

  while (performance.now() < deadline) {
    // A plain expression, as a locator would load Playwright's own script into the page and count
    // in its script time.
    rendered =
      (await page.evaluate(`Boolean(document.querySelector(${JSON.stringify(APP_SELECTOR)}))`)) ===
      true;

    const probe = await readProbe(page);

    if (rendered && probe.now - probe.lastMutation > quiet) return;

    await Bun.sleep(100);
  }

  throw new Error(
    rendered
      ? `${url} DOM did not settle within ${timeout}ms.`
      : `${url} did not render the app (${APP_SELECTOR}) within ${timeout}ms.`,
  );
};

// The bench's one headless Chrome, launched by the first page that needs it.
let launched: Promise<Browser> | undefined;
let release: (() => void) | undefined;

/** Closes the bench's Chrome, if it launched one. */
export const closeBrowser = async () => {
  const browser = launched;

  launched = undefined;
  release?.();
  await (await browser)?.close();
};

const benchBrowser = () => {
  // A signal that stops the run closes it too.
  release = ownCleanup(closeBrowser);

  return chromium.launch({ executablePath: chromeExecutable() });
};

/** The bench's one headless Chrome, launched on first use and closed by `closeBrowser`. */
export const benchChrome = () => (launched ??= benchBrowser());

// How far the bench's pages move their clock, which is the bench demo's once one has started.
let pageClock = 0;

/** Moves the clock of the pages the bench opens from now on `offset` ms from the real one. */
export const movePageClock = (offset: number) => {
  pageClock = offset;
};

/** A context of `browser` whose pages run on the bench's clock. */
export const benchContext = async (browser: Browser, options: BrowserContextOptions) => {
  const context = await browser.newContext(options);

  await context.addInitScript(moveClock, pageClock);

  return context;
};

type OpenOptions = { loadTimeout?: number; settleTimeout?: number; browser?: Browser };

/**
 * Opens `url` in a fresh context of `browser`, the bench's own Chrome unless a test passes one, and
 * requires a loaded, rendered app with a quiet DOM. `close` closes the context.
 */
export const openSettled = async (
  url: string,
  { loadTimeout = 60_000, settleTimeout = 30_000, browser }: OpenOptions = {},
): Promise<Settled> => {
  const owner = browser ?? (await benchChrome());

  const context = await benchContext(owner, { viewport: { width: 1440, height: 900 } });

  try {
    const page = await context.newPage();
    const session = await context.newCDPSession(page);

    await session.send('Performance.enable');
    await page.addInitScript(PROBE);

    try {
      await page.goto(url, { timeout: loadTimeout, waitUntil: 'load' });
    } catch (error) {
      if (error instanceof errors.TimeoutError)
        throw new Error(`${url} did not load within ${loadTimeout}ms.`, { cause: error });

      throw new Error(`${url} navigation failed: ${String(error)}.`, { cause: error });
    }

    await settled(page, url, settleTimeout);

    return { page, session, close: () => context.close() };
  } catch (error) {
    await context.close();
    throw error;
  }
};

const coldLoad = async (url: string) => {
  const { page, session, close } = await openSettled(url);

  try {
    const probe = await readProbe(page);
    const { ScriptDuration } = await chromeMetrics(session);

    await session.send('HeapProfiler.collectGarbage');

    const { Nodes, JSHeapUsedSize } = await chromeMetrics(session);

    return {
      lcp: probe.lcp,
      script: ScriptDuration * 1000,
      blocking: probe.blocking,
      nodes: Nodes,
      heap: JSHeapUsedSize,
    };
  } finally {
    await close();
  }
};

/** LCP, script time, blocking time, DOM nodes and heap of each page's first load, median of runs. */
export const measureLoads = async (origin: string): Promise<Metric[]> => {
  const metrics: Metric[] = [];

  for (const [name, { url }] of Object.entries(PAGES)) {
    const of = await medians(LOAD_RUNS, () => coldLoad(origin + url));

    metrics.push(
      measured('lcp', `load: ${name} lcp`, of('lcp')),
      measured('script', `load: ${name} script`, of('script')),
      measured('blocking', `load: ${name} blocking time`, of('blocking')),
      measured('dom nodes', `load: ${name} dom nodes`, of('nodes')),
      measured('heap', `load: ${name} js heap`, of('heap')),
    );
  }

  return metrics;
};

// Each round visits every main page once, through the app's router like a click would.
const NAVIGATION_ROUNDS = 10;

/**
 * How much the JS heap and Chrome's count of loaded resources grow over ten rounds of client-side
 * navigation between the main pages, after one round that loads their code and data. Steady growth
 * is a leak; a request whose answer is never read stays a resource.
 */
export const measureGrowth = async (origin: string): Promise<Metric[]> => {
  const urls = Object.values(PAGES).map(({ url }) => url);
  const { page, session, close } = await openSettled(origin + urls[0]);

  const retained = async () => {
    await settled(page, urls[0], 30_000);
    await session.send('HeapProfiler.collectGarbage');

    return chromeMetrics(session);
  };

  const round = async () => {
    for (const url of [...urls.slice(1), urls[0]]) {
      await page.evaluate(`window.__TSR_ROUTER__.navigate({ href: ${JSON.stringify(url)} })`);
      await settled(page, url, 30_000, 250);
    }
  };

  try {
    await round();

    const before = await retained();

    await repeat(NAVIGATION_ROUNDS, round);

    const after = await retained();

    return [
      measured(
        'heap',
        `load: js heap growth over ${NAVIGATION_ROUNDS} rounds`,
        after.JSHeapUsedSize - before.JSHeapUsedSize,
      ),
      measured(
        'retained',
        `load: resources growth over ${NAVIGATION_ROUNDS} rounds`,
        after.Resources - before.Resources,
      ),
    ];
  } finally {
    await close();
  }
};

const ChatSchema = z.object({ key: z.string() });

// The demo's scripted model answers each follow-up in a plain chat with a short acknowledgement,
// and a request to explain at length with a fixed reply of about 5 KB.
const FOLLOW_UPS = Array.from(
  { length: 10 },
  (_, index) =>
    `Follow-up ${index + 1}: keep the pricing card on one line on wide screens, move the price under the plan name on phones, and keep the annual toggle where it is.`,
);

const LONG_REQUEST = 'Explain it at length.';

// Two chats, each streaming the long reply three times: six long replies in all.
const STREAM_RUNS = 2;
const LONG_REPLIES = 3;

type Recorder = ReturnType<typeof recordEvents>;

/** Sends `content` to the chat, waits for its reply to finish streaming, and says how long. */
const exchange = async (origin: string, key: string, content: string, conversation: Recorder) => {
  const sent = performance.now();

  await post(origin, `/api/tickets/${key}/messages`, { content, requestId: crypto.randomUUID() });
  await conversation.quiet(sent);

  return (conversation.counts.lastAt - sent) / 1000;
};

const streamOnce = async (origin: string) => {
  const { key } = ChatSchema.parse(
    await post(origin, '/api/chats', {
      content: 'Draft a short note for the team.',
      mode: 'folder',
    }),
  );

  const conversation = recordEvents(origin, `${ticketPath(key)}/events`);

  await conversation.quiet(0);

  const { page, close } = await openSettled(`${origin}/chat/${key}`);
  const dashboard = recordEvents(origin, dashboardEventsPath());

  // Counts start again from here, past the page's first load and each earlier exchange.
  const restart = async () => {
    await page.evaluate('window.__benchProbe.commits = 0');
    conversation.reset();
    dashboard.reset();
  };

  // One long reply's stream, without the timed agent refreshes that would land in it anyway.
  const longReply = async () => {
    await restart();

    const seconds = await exchange(origin, key, LONG_REQUEST, conversation);
    const { counts } = conversation;
    const { commits } = await readProbe(page);

    return {
      bytes: counts.bytes - counts.refreshBytes,
      patches: counts.patches - counts.refreshes,
      commits,
      commitsPerSecond: commits / seconds,
    };
  };

  try {
    await Bun.sleep(1000);
    await restart();

    for (const content of FOLLOW_UPS) await exchange(origin, key, content, conversation);

    const dashboards = dashboard.counts.sizes;

    return { dashboards, long: await repeat(LONG_REPLIES, longReply) };
  } finally {
    await Promise.all([close(), conversation.stop(), dashboard.stop()]);
  }
};

/**
 * The size of each whole dashboard the stream sends while the scripted model answers ten short
 * follow-ups, then what streaming one long reply costs.
 *
 * How many dashboards ten replies send, and the replies' own patches and commits, aren't metrics:
 * whether an update lands in one 150 ms stream tick or two changes by timing, so they move 10-20%
 * between runs.
 */
export const measureStreaming = async (origin: string): Promise<Metric[]> => {
  const runs = await repeat(STREAM_RUNS, () => streamOnce(origin));

  const long = (key: 'bytes' | 'patches' | 'commits' | 'commitsPerSecond') =>
    median(runs.flatMap((run) => run.long.map((reply) => reply[key])));

  return [
    measured(
      'stream bytes',
      'stream: dashboard size while replying',
      median(runs.flatMap((run) => run.dashboards)),
    ),
    measured('stream bytes', 'stream: long reply bytes', long('bytes')),
    measured('patches', 'stream: long reply patches', long('patches')),
    measured('commits', 'stream: long reply react commits', long('commits')),
    measured('commit rate', 'stream: long reply react commits/s', long('commitsPerSecond')),
  ];
};
