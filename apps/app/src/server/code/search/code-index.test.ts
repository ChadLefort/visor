import { afterEach, expect, it } from 'bun:test';

import { configure, getConfig, type LogRecord } from '@logtape/logtape';
import { eventually } from '@visor/testing/eventually.fixture';

import { rescan, restartable, watchIndex, WatchStopped } from './code-index';

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const close of cleanups.splice(0)) close();
});

it('asks for a rescan again until one has started, as FFF skips it while others are busy', async () => {
  let asked = 0;

  const finder = {
    scanFiles: () => {
      asked += 1;

      return { ok: true as const, value: undefined };
    },
    isScanning: () => asked >= 3,
    waitForScan: async () => ({ ok: true as const, value: true }),
  };

  await rescan(finder);
  expect(asked).toBe(3);
});

const restartingFinder = () => {
  const state = { reindexed: 0, watching: 0, started: 0, scanned: () => {} };

  const finder = {
    reindex: () => {
      state.reindexed += 1;

      return { ok: true as const, value: undefined };
    },
    waitForScan: () =>
      new Promise<{ ok: true; value: boolean }>((resolve) => {
        state.scanned = () => resolve({ ok: true, value: true });
      }),
  };

  const watch = () => {
    state.watching += 1;
    state.started += 1;

    return () => {
      state.watching -= 1;
    };
  };

  return { state, index: restartable(finder, '/code', watch) };
};

it('runs one restart at a time, and never listens again once closed mid-restart', async () => {
  const { state, index } = restartingFinder();

  const first = index.restart(1000);
  const second = index.restart(1000);

  expect(state).toMatchObject({ reindexed: 1, watching: 0 });
  state.scanned();
  await Promise.all([first, second]);
  expect(state).toMatchObject({ reindexed: 1, watching: 1, started: 2 });

  const third = index.restart(1000);

  index.close();
  state.scanned();
  await third;
  expect(state).toMatchObject({ reindexed: 2, watching: 0, started: 2 });

  await index.restart(1000);
  expect(state).toMatchObject({ reindexed: 2, watching: 0 });
});

const scanProgress = (isScanning: boolean) => ({
  ok: true as const,
  value: { scannedFilesCount: 1, isScanning, isWatcherReady: !isScanning, isWarmupComplete: true },
});

// A finder whose watcher comes up only once the test lets it, and whose scan runs until it says.
const comingUp = () => {
  const state = { up: false, scanning: false, asked: 0 };

  const finder = {
    watch: () => {
      state.asked += 1;

      return state.up
        ? { ok: true as const, value: () => {} }
        : { ok: false as const, error: 'watcher not ready' };
    },
    getScanProgress: () => scanProgress(state.scanning),
  };

  return { state, finder };
};

const captureWatchLogs = async () => {
  const logging = getConfig();
  const records: LogRecord[] = [];

  await configure({
    sinks: { capture: (record) => void records.push(record) },
    loggers: [
      { category: ['visor', 'code', 'watch'], sinks: ['capture'], lowestLevel: 'warning' },
      { category: ['logtape', 'meta'], lowestLevel: 'warning' },
    ],
    reset: true,
  });
  cleanups.push(() => {
    if (logging) void configure({ ...logging, reset: true });
  });

  return records;
};

it('says when it gives up on a watcher, rather than going quiet', async () => {
  const records = await captureWatchLogs();
  const { state, finder } = comingUp();
  const { ready } = watchIndex(finder, '/fixture/repo', () => {}, { retry: 1, tries: 4 });

  await expect(ready).rejects.toThrow('Visor could not watch this folder for changes.');
  expect(state.asked).toBe(4);
  expect(records.map(({ level, properties }) => [level, properties])).toEqual([
    ['error', { folder: '/fixture/repo', tries: 4, error: 'watcher not ready' }],
  ]);
});

it('hears what happened while its watcher was coming up as a rescan', async () => {
  const heard: unknown[] = [];
  const { state, finder } = comingUp();

  const started = watchIndex(finder, '/fixture/repo', (events) => heard.push(...events), {
    retry: 1,
    tries: 1000,
  });

  await eventually(() => state.asked > 2);
  state.up = true;
  await started.ready;
  expect(heard).toEqual([{ kind: 'rescan', path: '/fixture/repo' }]);
});

it('never refuses a watcher while the first scan is still running', async () => {
  const { state, finder } = comingUp();

  state.scanning = true;

  const { ready } = watchIndex(finder, '/fixture/repo', () => {}, { retry: 1, tries: 2 });

  // Far past its two tries, but none of them count while the scan runs.
  await eventually(() => state.asked > 20);
  state.scanning = false;
  state.up = true;
  await ready;
});

it('answers a wait that a stop cuts short, rather than leaving it hanging', async () => {
  const { finder } = comingUp();
  const started = watchIndex(finder, '/fixture/repo', () => {}, { retry: 1, tries: 1000 });

  started.stop();
  await expect(started.ready).rejects.toBeInstanceOf(WatchStopped);
});
