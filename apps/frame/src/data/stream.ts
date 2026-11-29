import {
  FRAME_SERVERS_EVENT,
  FrameEventNames,
  framePath,
  FrameStreamSchemas,
} from '@visor/shared/frame';
import { FRAME_RING_EVENT } from '@visor/shared/frame-camera';

import { parseRing } from '../camera/ring';
import type { FrameStore, SectionName, Sections } from './store';

export const STREAM_URL = framePath('stream');

export const parseSection = <N extends SectionName>(
  name: N,
  data: string,
): Sections[N] | undefined => {
  let json: unknown;

  try {
    json = JSON.parse(data);
  } catch {
    return undefined;
  }

  const result = FrameStreamSchemas[name].safeParse(json);

  return result.success ? (result.data as Sections[N]) : undefined;
};

/** Beszel's servers stay text until a server card's code checks them (servers/useServers.ts). */
const keepServers = (
  source: Pick<Source, 'addEventListener'>,
  store: FrameStore,
  heard: () => void,
) =>
  source.addEventListener(FRAME_SERVERS_EVENT, (event) => {
    if (event instanceof MessageEvent && typeof event.data === 'string') {
      heard();
      store.set('servers', event.data);
    }
  });

const FIRST_RETRY_MS = 1000;
const LAST_RETRY_MS = 60_000;

export const retryDelay = (attempt: number, random = Math.random) => {
  const base = Math.min(LAST_RETRY_MS, FIRST_RETRY_MS * 2 ** Math.min(attempt, 10));

  return Math.round(base * (0.75 + random() * 0.5));
};

/** Visor pings every 30 s; once it has, this long without a word means the link is dead. */
export const SILENCE_MS = 70_000;

type Source = {
  addEventListener(name: string, listener: (event: Event) => void): void;
  close(): void;
  onopen: ((event: Event) => void) | null;
  onerror: ((event: Event) => void) | null;
};

export type StreamDeps = {
  open: (url: string) => Source;
  probe: (url: string) => Promise<number | undefined>;
  now: () => number;
  setTimer: (run: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer: (timer: ReturnType<typeof setTimeout>) => void;
  random?: () => number;
};

const PROBE_MS = 10_000;

const browserProbe = async (url: string) => {
  const controller = new AbortController();
  // Chrome 106 has no AbortSignal.any, so one controller takes both the timeout and the cut.
  const timeout = setTimeout(() => controller.abort(), PROBE_MS);

  try {
    const response = await fetch(url, {
      headers: { accept: 'text/event-stream' },
      signal: controller.signal,
    });

    return response.status;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
};

export const browserDeps = (): StreamDeps => ({
  open: (url) => new EventSource(url),
  probe: browserProbe,
  now: Date.now,
  setTimer: (run, ms) => setTimeout(run, ms),
  clearTimer: (timer) => clearTimeout(timer),
});

export const startStream = (store: FrameStore, deps: StreamDeps) => {
  const last = new Map<SectionName, string>();
  let source: Source | undefined;
  let attempt = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let pinged = false;
  let since: number | undefined;
  let stopped = false;

  const heard = () => {
    if (!pinged) return;

    if (watchdog !== undefined) deps.clearTimer(watchdog);

    watchdog = deps.setTimer(() => fail(), SILENCE_MS);
  };

  const receive = (name: SectionName, data: string) => {
    since = deps.now();
    heard();

    if (last.get(name) === data) return;

    const section = parseSection(name, data);

    if (section === undefined) return;

    last.set(name, data);
    store.set(name, section);

    if (name === 'brightness') store.set('streamedBrightness', store.get('brightness'));
  };

  const close = () => {
    source?.close();
    source = undefined;

    if (watchdog !== undefined) deps.clearTimer(watchdog);

    watchdog = undefined;
  };

  const fail = () => {
    if (stopped || !source) return;

    close();

    // A revoked frame stays on the pair screen through its retries rather than flashing the photos.
    const unpaired = store.get('connection').state === 'unpaired';

    if (!unpaired) store.set('connection', { state: 'offline', since });

    void deps.probe(STREAM_URL).then((status) => {
      if (stopped) return;

      if (status === 401) {
        if (!unpaired) store.set('connection', { state: 'unpaired' });
      } else if (unpaired) store.set('connection', { state: 'offline', since });

      retry = deps.setTimer(open, retryDelay(attempt++, deps.random));
    });
  };

  const open = () => {
    if (stopped) return;

    const current = deps.open(STREAM_URL);

    source = current;

    for (const name of FrameEventNames)
      current.addEventListener(name, (event) => {
        if (event instanceof MessageEvent && typeof event.data === 'string')
          receive(name, event.data);
      });

    keepServers(current, store, heard);

    current.addEventListener(FRAME_RING_EVENT, (event) => {
      const ring = event instanceof MessageEvent ? parseRing(String(event.data)) : undefined;

      heard();

      if (ring) store.set('ring', { ...ring, heard: deps.now() });
    });
    current.addEventListener('ping', () => {
      pinged = true;
      heard();
    });
    current.onopen = () => {
      attempt = 0;
      store.set('connection', { state: 'live', since });
    };
    current.onerror = () => {
      if (source === current) fail();
    };
  };

  open();

  return () => {
    stopped = true;

    if (retry !== undefined) deps.clearTimer(retry);

    close();
  };
};
