import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { chromium } from '@playwright/test';
import type { CDPSession, Page } from '@playwright/test';
import {
  DEFAULT_FRAME_LAYOUT,
  FramePhotosSchema,
  FrameTodaySchema,
} from '@visor/frame-shared/wire/frame';
import { timingsLine } from '@visor/shared/build/bench-timings';
import * as z from 'zod/mini';

import { fixtureHome } from '../src/testing/sections.fixture';
import { FIXTURE_CODE, startFrameServer } from '../src/testing/server.fixture';
import type { FrameServer } from '../src/testing/server.fixture';
import { encodeQr } from '../src/today/qr';
import { QR_CASES, qrText } from '../src/today/qr-cases';
import { buildFrame } from './bundle';

/**
 * The frame's timings for `bun run bench`, on a CPU slowed six times as on its ARM board: first idle
 * paint, tap feedback, long tasks, and the main thread an idle page spends on updates and the
 * minute. Builds the page, serves it from the frame's stand-in Visor, drives the Chrome named by
 * `--chrome` (Playwright's own without it), and prints one line, `frame timings: ` and a JSON list
 * of names and milliseconds. The bench owns the kinds and budgets.
 */

const THROTTLE = 6;

// Three runs of the paint and tap, so one slow run doesn't decide; the idle costs average ten each.
const RUNS = 3;

const SCREEN = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, hasTouch: true };

const RecordedSchema = z.object({
  marks: z.record(z.string(), z.number()),
  long: z.array(z.number()),
});

const instrument = (page: Page) =>
  page.addInitScript(() => {
    const marks: Record<string, number> = {};
    const long: number[] = [];
    const realFrame = window.requestAnimationFrame.bind(window);
    const realTimeout = window.setTimeout.bind(window);

    Object.assign(window, { __frame: { marks, long } });

    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: true });

    document.addEventListener('pointerdown', (event) => (marks.tap = event.timeStamp), true);
    document.addEventListener('click', () => (marks.click = performance.now()), true);

    new MutationObserver(() => {
      if (marks.clock === undefined && document.querySelector('.clock-card')) {
        marks.clock = performance.now();
      }

      if (marks.photo === undefined && document.querySelector('.slide.is-front')) {
        marks.photo = performance.now();
      }

      if (
        marks.tap !== undefined &&
        marks.shown === undefined &&
        document.querySelector('.active .header')
      ) {
        marks.commit = performance.now();
        // Just after the frame that draws it: a task queued from that frame runs once it painted.
        realFrame(() => realTimeout(() => (marks.shown = performance.now())));
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class'],
    });
  });

const recorded = async (page: Page) => RecordedSchema.parse(await page.evaluate('window.__frame'));

const resetLong = (page: Page) => page.evaluate('window.__frame.long.length = 0');

const longest = async (page: Page) => Math.max(0, ...(await recorded(page)).long);

const photoShown = (page: Page) => page.locator('.slide.is-front').waitFor({ state: 'attached' });

// The dashboard's code loads two seconds after the photos and renders hidden; a tap before then
// waits on it.
const dashboardLoaded = (page: Page) => page.locator('.active').waitFor({ state: 'attached' });

const throttle = async (page: Page) => {
  const session = await page.context().newCDPSession(page);

  await session.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });

  return session;
};

const taskMs = async (session: CDPSession) => {
  const { metrics } = await session.send('Performance.getMetrics');

  return (metrics.find(({ name }) => name === 'TaskDuration')?.value ?? 0) * 1000;
};

const morning = async (page: Page, frame: FrameServer) => {
  await page.goto(`${frame.url}#pair=${FIXTURE_CODE}`);
  await photoShown(page);
  await instrument(page);

  const session = await throttle(page);

  await session.send('Network.clearBrowserCache');
  await page.goto(frame.url);
  await photoShown(page);

  const { marks } = await recorded(page);

  await dashboardLoaded(page);
  await resetLong(page);
  // A click, since touch emulation stops once a second CDP session sets the CPU rate; it sends the
  // same pointer events.
  await page.getByRole('button', { name: 'Show today' }).click();
  await page.getByRole('heading', { name: 'Needs you' }).waitFor();
  await page.waitForFunction('window.__frame.marks.shown !== undefined');

  const after = (await recorded(page)).marks;
  const wake = await longest(page);

  await resetLong(page);
  await page.getByRole('button', { name: 'Home' }).click();
  await page.getByRole('group', { name: 'Rooms' }).waitFor();
  await page.getByRole('button', { name: 'Weather' }).click();
  await page.getByRole('region', { name: '7 days' }).waitFor();
  await page.getByRole('button', { name: 'Today' }).click();
  await page.getByRole('heading', { name: 'Needs you' }).waitFor();

  const tabs = await longest(page);

  await resetLong(page);
  frame.push('today', { ...FrameTodaySchema.parse(frame.section('today')), needsCount: 3 });
  await page.waitForFunction(() => document.querySelector('.count')?.textContent === '3');

  const tap = (mark: number | undefined) => (mark ?? Number.NaN) - (after.tap ?? Number.NaN);

  return {
    'first idle paint': marks.clock ?? Number.NaN,
    'first photo': marks.photo ?? Number.NaN,
    'tap to click': tap(after.click),
    'tap to commit': tap(after.commit),
    'tap to today': tap(after.shown),
    'longest task on wake': wake,
    'longest task switching tabs': tabs,
    'longest task on an update': await longest(page),
  };
};

const openIdle = async (page: Page, frame: FrameServer) => {
  // At the start of a minute, with photos that never swap, so only what's measured runs.
  await page.clock.install({ time: new Date('2026-11-11T12:00:01Z') });
  frame.push('layout', {
    ...DEFAULT_FRAME_LAYOUT,
    idle: [...DEFAULT_FRAME_LAYOUT.idle, { id: 'needs', kind: 'needs', x: 11, y: 0, w: 5, h: 1 }],
  });
  await page.goto(`${frame.url}#pair=${FIXTURE_CODE}`);
  await photoShown(page);
  // A new photos section restarts the slideshow, so the photo shows again after it.
  frame.push('photos', { ...FramePhotosSchema.parse(frame.section('photos')), seconds: 3600 });
  await photoShown(page);
  await page.clock.runFor(2500);
  await dashboardLoaded(page);

  const session = await throttle(page);

  await session.send('Performance.enable');

  return session;
};

const idle = async (page: Page, frame: FrameServer) => {
  const session = await openIdle(page, frame);
  const today = FrameTodaySchema.parse(frame.section('today'));

  const showToday = async (needs: number) => {
    frame.push('today', { ...today, needsCount: needs });
    await page.getByText(`${needs} need you`).waitFor();
  };

  let start = await taskMs(session);

  for (let index = 0; index < 10; index++) await showToday(10 + index);

  const todayEach = ((await taskMs(session)) - start) / 10;

  start = await taskMs(session);

  // The hidden dashboard sits on Today, which reads no Home section, so nothing shows these. The
  // stream keeps its order, so once a Today update after them shows, they've landed; its own cost
  // comes off.
  const home = fixtureHome();

  for (let index = 0; index < 10; index++) {
    frame.push('home', {
      ...home,
      entities: home.entities.map((entity) =>
        entity.id === 'light.porch' ? { ...entity, state: index % 2 ? 'off' : 'on' } : entity,
      ),
    });
  }

  await showToday(30);

  const homeEach = ((await taskMs(session)) - start - todayEach) / 10;

  start = await taskMs(session);
  await page.clock.runFor(60_000);
  await page.waitForFunction(() =>
    document.querySelector('.clock-card-time')?.textContent?.includes(':01'),
  );

  return {
    'idle today update': todayEach,
    'idle home update': homeEach,
    'idle minute tick': (await taskMs(session)) - start,
  };
};

const largestQr = () => {
  const longest = QR_CASES.find(({ name }) => name === 'version 40 full');

  if (!longest) throw new Error('The QR cases have no version 40 code.');

  // Once first, so the JIT's warm-up doesn't count.
  encodeQr(qrText(longest));

  const started = performance.now();

  encodeQr(qrText(longest));

  return performance.now() - started;
};

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const chromeArg = process.argv.indexOf('--chrome');
const executablePath = chromeArg === -1 ? undefined : process.argv[chromeArg + 1];
const dist = await mkdtemp(join(tmpdir(), 'visor-frame-bench-'));
const browser = await chromium.launch({ executablePath });

try {
  await buildFrame(dist);

  const measure = async <T>(run: (page: Page, frame: FrameServer) => Promise<T>) => {
    const frame = startFrameServer({ dist, paired: false, timeZone: 'UTC' });
    const context = await browser.newContext({ ...SCREEN, timezoneId: 'UTC' });

    try {
      return await run(await context.newPage(), frame);
    } finally {
      await context.close();
      await frame.stop();
    }
  };

  const mornings: Record<string, number>[] = [];

  for (let run = 0; run < RUNS; run++) mornings.push(await measure(morning));

  const timings = [
    ...Object.keys(mornings[0] ?? {}).map((name) => ({
      name,
      ms: median(mornings.map((times) => times[name] ?? Number.NaN)),
    })),
    ...Object.entries(await measure(idle)).map(([name, ms]) => ({ name, ms })),
    { name: 'largest QR code', ms: largestQr() },
  ];

  console.log(timingsLine('frame', timings));
} finally {
  await browser.close();
  await rm(dist, { recursive: true, force: true });
}
