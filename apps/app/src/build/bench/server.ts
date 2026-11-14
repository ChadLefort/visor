import { SnapshotPatchSchema } from '@visor/shared/snapshot-patch';
import * as z from 'zod/mini';

import { PAGES } from './build';
import { measured, median, type Metric, percentile } from './metrics';

/** What the app's own pages send, so the API's Origin checks pass. */
const pageHeaders = (origin: string) => ({ origin, 'sec-fetch-site': 'same-origin' });

export const post = async (origin: string, path: string, body: unknown): Promise<unknown> => {
  const response = await fetch(origin + path, {
    method: 'POST',
    headers: { ...pageHeaders(origin), 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) throw new Error(`POST ${path} answered ${response.status}.`);

  return response.json();
};

// Agent-only refreshes, like a new provider limit observation, belong to idle traffic.
const isRefresh = (data: string) => {
  const patch = SnapshotPatchSchema.safeParse(JSON.parse(data));

  return (
    patch.success &&
    patch.data.append === undefined &&
    patch.data.text === undefined &&
    !patch.data.unset.length &&
    Object.keys(patch.data.set).join() === 'agent'
  );
};

const NO_EVENTS = { events: 0, patches: 0, bytes: 0, refreshes: 0, refreshBytes: 0 };

// `sizes` holds each event's size but the pings', like each whole dashboard sent.
type Counts = typeof NO_EVENTS & { lastAt: number; sizes: number[] };

// One event, as its block of lines with the blank line that ends it.
const count = (counts: Counts, block: string) => {
  const bytes = Buffer.byteLength(block);

  counts.events += 1;
  counts.bytes += bytes;
  counts.lastAt = performance.now();

  if (!/^event: ping$/m.test(block)) counts.sizes.push(bytes);

  if (!/^event: patch$/m.test(block)) return;

  counts.patches += 1;

  if (isRefresh(/^data: (.*)$/m.exec(block)?.[1] ?? '')) {
    counts.refreshes += 1;
    counts.refreshBytes += bytes;
  }
};

/**
 * Counts one SSE stream's events and bytes as the server sends them, and apart from them the
 * conversation's timed agent refreshes, which idle traffic covers.
 */
export const recordEvents = (origin: string, path: string) => {
  const abort = new AbortController();
  const counts: Counts = { ...NO_EVENTS, lastAt: 0, sizes: [] };

  const read = async () => {
    const response = await fetch(origin + path, {
      headers: { ...pageHeaders(origin), accept: 'text/event-stream' },
      signal: abort.signal,
    });

    if (!response.body) return;

    let pending = '';

    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      pending += chunk;

      for (let end = pending.indexOf('\n\n'); end >= 0; end = pending.indexOf('\n\n')) {
        count(counts, pending.slice(0, end + 2));
        pending = pending.slice(end + 2);
      }
    }
  };

  const reading = read().catch((error: unknown) => {
    if (!abort.signal.aborted) throw error;
  });

  return {
    counts,
    reset: () => Object.assign(counts, NO_EVENTS, { sizes: [] }),
    /** Waits for an event after `since`, then for `calm` milliseconds with none. */
    quiet: async (since: number, calm = 1000, timeout = 90_000) => {
      const deadline = performance.now() + timeout;

      while (counts.lastAt <= since || performance.now() - counts.lastAt < calm) {
        if (performance.now() > deadline) throw new Error(`${path} never went quiet.`);

        await Bun.sleep(100);
      }
    },
    stop: async () => {
      abort.abort();
      await reading;
    },
  };
};

// Times `path` alone, request after request, to the first byte and to the whole body.
const timeRequests = async (origin: string, path: string, count: number) => {
  const firstByte: number[] = [];
  const whole: number[] = [];

  for (let attempt = 0; attempt < count + 10; attempt += 1) {
    const started = performance.now();
    const response = await fetch(origin + path, { headers: pageHeaders(origin) });
    const headersAt = performance.now();

    await response.arrayBuffer();

    if (!response.ok) throw new Error(`GET ${path} answered ${response.status}.`);

    // The first ten warm the caches the server keeps between requests.
    if (attempt >= 10) {
      firstByte.push(headersAt - started);
      whole.push(performance.now() - started);
    }
  }

  return { firstByte, whole };
};

const ROUNDS = 3;

type Timings = Awaited<ReturnType<typeof timeRequests>>;

/**
 * Times each path in `ROUNDS` rounds and pools the samples, so recurring stalls count.
 */
const timeRounds = async <Path extends string>(origin: string, paths: Path[], count: number) => {
  const rounds = new Map<Path, Timings[]>(paths.map((path) => [path, []]));

  for (let round = 0; round < ROUNDS; round += 1)
    for (const path of paths) rounds.get(path)?.push(await timeRequests(origin, path, count));

  return (path: Path, statistic: (timings: Timings) => number) => {
    const samples = rounds.get(path) ?? [];

    return statistic({
      firstByte: samples.flatMap(({ firstByte }) => firstByte),
      whole: samples.flatMap(({ whole }) => whole),
    });
  };
};

/** p50 and p90 of the reads every open page makes. */
export const measureServer = async (origin: string): Promise<Metric[]> => {
  const day = (offset: number) =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

  const timeZone = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone);

  const endpoints = {
    '/api/dashboard': '/api/dashboard',
    '/api/calendar/sources': `/api/calendar/sources?start=${day(-14)}&end=${day(28)}&timeZone=${timeZone}`,
    'conversation open': '/api/tickets/TEST-436',
  };

  const pooled = await timeRounds(origin, Object.values(endpoints), 40);

  return Object.entries(endpoints).flatMap(([name, path]) => [
    measured(
      'server',
      `server: ${name} p50`,
      pooled(path, ({ whole }) => percentile(whole, 0.5)),
    ),
    measured(
      'server tail',
      `server: ${name} p90`,
      pooled(path, ({ whole }) => percentile(whole, 0.9)),
    ),
  ]);
};

/**
 * Each main page's server render: the median time to its first byte and to the whole HTML. The
 * demo runs in the environment the app's backend launcher gives its server, so this measures the
 * React build the app ships with.
 */
export const measureRender = async (origin: string): Promise<Metric[]> => {
  const pages = Object.entries(PAGES);

  const pooled = await timeRounds(
    origin,
    pages.map(([, { url }]) => url),
    20,
  );

  return pages.flatMap(([name, { url }]) => [
    measured(
      'render',
      `render: ${name} first byte`,
      pooled(url, ({ firstByte }) => median(firstByte)),
    ),
    measured(
      'render',
      `render: ${name} html`,
      pooled(url, ({ whole }) => median(whole)),
    ),
  ]);
};

/** Waits out the burst of updates while the demo seeds its tickets and chats. */
export const seeded = async (origin: string) => {
  const dashboard = recordEvents(origin, '/api/events');

  try {
    await dashboard.quiet(0, 3000);
  } finally {
    await dashboard.stop();
  }
};

const DashboardSchema = z.object({
  tickets: z.array(z.object({ status: z.string() })),
  chats: z.array(z.object({ status: z.string() })),
});

/** Waits, up to a limit, until nothing in the demo is running, like its minute-long chat. */
export const settle = async (origin: string) => {
  const deadline = performance.now() + 180_000;

  while (performance.now() < deadline) {
    const response = await fetch(`${origin}/api/dashboard`, { headers: pageHeaders(origin) });

    if (!response.ok) throw new Error(`GET /api/dashboard answered ${response.status}.`);

    const { tickets, chats } = DashboardSchema.parse(await response.json());

    if (![...tickets, ...chats].some(({ status }) => status === 'running')) return;

    await Bun.sleep(1000);
  }

  throw new Error('Demo tickets or chats are still running after the 180s settling deadline.');
};

const IDLE_MS = 20_000;

/** Stream traffic per minute with nothing happening: the dashboard and an open conversation. */
export const measureIdle = async (origin: string): Promise<Metric[]> => {
  const streams = {
    dashboard: recordEvents(origin, '/api/events'),
    conversation: recordEvents(origin, '/api/tickets/TEST-436/events'),
  };

  // Each stream opens with a full snapshot, which isn't idle traffic.
  await Bun.sleep(2000);

  for (const stream of Object.values(streams)) stream.reset();

  await Bun.sleep(IDLE_MS);

  return Promise.all(
    Object.entries(streams).map(async ([name, stream]) => {
      await stream.stop();

      return measured(
        'stream bytes',
        `idle: ${name} bytes/min`,
        (stream.counts.bytes * 60_000) / IDLE_MS,
      );
    }),
  );
};
