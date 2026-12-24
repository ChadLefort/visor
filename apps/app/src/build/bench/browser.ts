import { ticketPath } from '@visor/shared/chats/ticket-path';
import { dashboardEventsPath } from '@visor/shared/streams/transport';
import { chromeExecutable } from '@visor/testing/browser/chrome';
import { chromium, errors } from 'playwright';
import type { Browser, BrowserContextOptions, CDPSession, Page } from 'playwright';
import * as z from 'zod/mini';

import { moveClock } from '~/demo/clock';

import { measured, median } from './metrics';
import type { Metric } from './metrics';
import { LOADED_PAGES, PAGES } from './pages';
import { ownCleanup } from './process';
import { post, recordEvents } from './server';

// Five loads keep one slow run from dominating the median.
const LOAD_RUNS = 5;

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
  const events = [];
  const keep = (entry) => {
    if (entry.interactionId) {
      events.push({
        id: entry.interactionId,
        duration: entry.duration,
        processingStart: entry.processingStart,
        processingEnd: entry.processingEnd,
      });
    }
  };
  const timing = new PerformanceObserver((list) => list.getEntries().forEach(keep));
  timing.observe({ type: 'event', durationThreshold: 16, buffered: true });
  probe.drainEvents = () => {
    timing.takeRecords().forEach(keep);
    return events.splice(0);
  };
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

type Settled = { page: Page; session: CDPSession; close: () => Promise<void> };

const readProbe = async (page: Page) =>
  ProbeSchema.parse(await page.evaluate('({ ...window.__benchProbe, now: performance.now() })'));

const chromeMetrics = async (session: CDPSession) => {
  const { metrics } = MetricsSchema.parse(await session.send('Performance.getMetrics'));

  return Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
};

const APP_SELECTOR = '.app-shell, .settings-page';

export const settled = async (page: Page, url: string, timeout: number, quiet = 1000) => {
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

let launched: Promise<Browser> | undefined;
let release: (() => void) | undefined;

export const closeBrowser = async () => {
  const browser = launched;

  launched = undefined;
  release?.();
  await (await browser)?.close();
};

const benchBrowser = () => {
  release = ownCleanup(closeBrowser);

  return chromium.launch({ executablePath: chromeExecutable() });
};

export const benchChrome = () => (launched ??= benchBrowser());

// How far the bench's pages move their clock, which is the bench demo's once one has started.
let pageClock = 0;

export const movePageClock = (offset: number) => {
  pageClock = offset;
};

export const benchContext = async (browser: Browser, options: BrowserContextOptions) => {
  const context = await browser.newContext(options);

  await context.addInitScript(moveClock, pageClock);

  return context;
};

type OpenOptions = { loadTimeout?: number; settleTimeout?: number; browser?: Browser };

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
      if (error instanceof errors.TimeoutError) {
        throw new Error(`${url} did not load within ${loadTimeout}ms.`, { cause: error });
      }

      throw new Error(`${url} navigation failed: ${String(error)}.`, { cause: error });
    }

    await settled(page, url, settleTimeout);

    return { page, session, close: () => context.close() };
  } catch (error) {
    await context.close();
    throw error;
  }
};

// oxlint-disable-next-line visor/comments
// Chrome reports no Event Timing entry for an interaction under 16 ms, its lowest threshold.
const THRESHOLD = 16;

const EventSchema = z.array(
  z.object({
    id: z.number(),
    duration: z.number(),
    processingStart: z.number(),
    processingEnd: z.number(),
  }),
);

export type Sample = { duration: number; processing: number };

const drain = async (page: Page) => {
  await page.evaluate(
    'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined))))',
  );

  return EventSchema.parse(await page.evaluate('window.__benchProbe.drainEvents()'));
};

const interactionCount = async (page: Page) =>
  z.number().parse(await page.evaluate('performance.interactionCount'));

const samplesOf = (events: z.infer<typeof EventSchema>, count: number) => {
  const interactions = new Map<number, typeof events>();

  for (const event of events) {
    interactions.set(event.id, [...(interactions.get(event.id) ?? []), event]);
  }

  const samples: Sample[] = [...interactions.values()].map((entries) => ({
    duration: Math.max(...entries.map(({ duration }) => duration)),
    processing:
      Math.max(...entries.map(({ processingEnd }) => processingEnd)) -
      Math.min(...entries.map(({ processingStart }) => processingStart)),
  }));

  for (let missing = samples.length; missing < count; missing += 1) {
    samples.push({ duration: THRESHOLD, processing: THRESHOLD });
  }

  return samples;
};

export const timed = async (page: Page, what: string, act: () => Promise<void>) => {
  await drain(page);

  const before = await interactionCount(page);

  await act();

  const events = await drain(page);
  const count = (await interactionCount(page)) - before;

  if (count < 1) {
    throw new Error(`${what}: Chrome counted no interaction, so the input never landed.`);
  }

  return samplesOf(events, count);
};

const coldLoad = async (url: string) => {
  const { page, session, close } = await openSettled(url);

  try {
    const probe = await readProbe(page);

    const requests = z
      .number()
      .parse(
        await page.evaluate(
          "performance.getEntriesByType('resource').filter((entry) => new URL(entry.name).pathname.startsWith('/api/')).length",
        ),
      );

    const { ScriptDuration } = await chromeMetrics(session);

    await session.send('HeapProfiler.collectGarbage');

    const { Nodes, JSHeapUsedSize } = await chromeMetrics(session);

    return {
      lcp: probe.lcp,
      script: ScriptDuration * 1000,
      blocking: probe.blocking,
      nodes: Nodes,
      heap: JSHeapUsedSize,
      requests,
    };
  } finally {
    await close();
  }
};

export const measureLoads = async (origin: string): Promise<Metric[]> => {
  const metrics: Metric[] = [];

  const loaded = [
    ...Object.entries(PAGES).map(([name, { url }]) => [name, url]),
    ...Object.entries(LOADED_PAGES),
  ];

  for (const [name, url] of loaded) {
    const of = await medians(LOAD_RUNS, () => coldLoad(origin + url));

    metrics.push(
      measured('lcp', `load: ${name} lcp`, of('lcp')),
      measured('script', `load: ${name} script`, of('script')),
      measured('blocking', `load: ${name} blocking time`, of('blocking')),
      measured('dom nodes', `load: ${name} dom nodes`, of('nodes')),
      measured('heap', `load: ${name} js heap`, of('heap')),
      measured('requests', `load: ${name} api requests`, of('requests')),
    );
  }

  return metrics;
};

const NAVIGATION_ROUNDS = 10;
const SECONDARY_ROUNDS = 4;

const SECONDARY_PAGES = [
  '/github',
  '/github/aperture/test-chambers/pull/124',
  '/jira',
  '/todos',
  '/bot/connectors',
  '/servers',
  '/usage',
  '/work',
] as const;

const trackEventStreams = async (session: CDPSession) => {
  await session.send('Network.enable');

  const active = new Set<string>();
  let peak = 0;

  session.on('Network.responseReceived', ({ requestId, response }) => {
    if (response.mimeType !== 'text/event-stream') return;

    active.add(requestId);
    peak = Math.max(peak, active.size);
  });
  session.on('Network.loadingFinished', ({ requestId }) => active.delete(requestId));
  session.on('Network.loadingFailed', ({ requestId }) => active.delete(requestId));

  return () => peak;
};

const navigateLoop = async (page: Page, urls: readonly string[], backTo: string) => {
  for (const url of [...urls, backTo]) {
    await page.evaluate(`window.__TSR_ROUTER__.navigate({ href: ${JSON.stringify(url)} })`);
    await settled(page, url, 30_000, 250);
  }
};

type ChromeMetrics = Awaited<ReturnType<typeof chromeMetrics>>;

const mainGrowth = (before: ChromeMetrics, after: ChromeMetrics) => [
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
  measured(
    'dom nodes',
    `load: dom nodes growth over ${NAVIGATION_ROUNDS} rounds`,
    after.Nodes - before.Nodes,
  ),
  measured(
    'dom nodes',
    `load: event listeners growth over ${NAVIGATION_ROUNDS} rounds`,
    after.JSEventListeners - before.JSEventListeners,
  ),
];

const secondaryGrowth = (before: ChromeMetrics, after: ChromeMetrics) => [
  measured(
    'retained',
    `load: secondary pages resources growth over ${SECONDARY_ROUNDS} rounds`,
    after.Resources - before.Resources,
    5,
  ),
  measured(
    'dom nodes',
    `load: secondary pages event listeners growth over ${SECONDARY_ROUNDS} rounds`,
    after.JSEventListeners - before.JSEventListeners,
  ),
];

export const measureGrowth = async (origin: string): Promise<Metric[]> => {
  const urls = Object.values(PAGES).map(({ url }) => url);
  const { page, session, close } = await openSettled(origin + urls[0]);

  const retained = async () => {
    await settled(page, urls[0], 30_000);
    await session.send('HeapProfiler.collectGarbage');

    return chromeMetrics(session);
  };

  try {
    const peakStreams = await trackEventStreams(session);
    const main = () => navigateLoop(page, urls.slice(1), urls[0]);
    const secondary = () => navigateLoop(page, SECONDARY_PAGES, urls[0]);

    await main();

    const before = await retained();

    await repeat(NAVIGATION_ROUNDS, main);

    const after = await retained();

    await secondary();

    const beforeSecondary = await retained();

    await repeat(SECONDARY_ROUNDS, secondary);

    const afterSecondary = await retained();

    return [
      ...mainGrowth(before, after),
      ...secondaryGrowth(beforeSecondary, afterSecondary),
      measured('retained', 'load: open event stream connections', peakStreams(), 1),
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

const exchange = async (origin: string, key: string, content: string, conversation: Recorder) => {
  const sent = performance.now();

  await post(origin, `${ticketPath(key)}/messages`, { content, requestId: crypto.randomUUID() });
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
