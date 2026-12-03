import {
  ChannelEndEventSchema,
  ChannelMessageEventSchema,
  ChannelOpenEventSchema,
  isMultiplexedStreamPath,
  MAX_MULTIPLEX_CHANNELS,
  MULTIPLEX_EVENTS,
  MULTIPLEX_STREAM_PATH,
  multiplexClosePath,
  multiplexOpenPath,
} from '@visor/shared/streams/multiplex';
import { SSE_STALE_MS } from '@visor/shared/streams/transport';
import * as z from 'zod/mini';

const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 2;

const SessionIdSchema = z.string().check(z.minLength(1));

type ChannelListener = (event: MessageEvent<unknown>) => void;

export type StreamSource = {
  readonly url: string;
  readonly readyState: number;
  addEventListener(type: string, listener: ChannelListener): void;
  removeEventListener(type: string, listener: ChannelListener): void;
  close(): void;
};

class MultiplexedChannel implements StreamSource {
  readyState = CONNECTING;
  readonly #listeners = new Map<string, Set<ChannelListener>>();
  readonly #onClose: () => void;

  constructor(
    readonly url: string,
    onClose: () => void,
  ) {
    this.#onClose = onClose;
  }

  addEventListener(type: string, listener: ChannelListener) {
    let set = this.#listeners.get(type);

    if (!set) {
      set = new Set();
      this.#listeners.set(type, set);
    }

    set.add(listener);
  }

  removeEventListener(type: string, listener: ChannelListener) {
    this.#listeners.get(type)?.delete(listener);
  }

  emit(type: string, data?: string) {
    const set = this.#listeners.get(type);

    if (!set) {
      return;
    }

    const event = new MessageEvent(type, data === undefined ? undefined : { data });

    for (const listener of Array.from(set)) {
      listener(event);
    }
  }

  markOpen() {
    if (this.readyState !== CONNECTING) {
      return;
    }

    this.readyState = OPEN;
    this.emit('open');
  }

  fail() {
    if (this.readyState === CLOSED) {
      return;
    }

    this.readyState = CLOSED;
    this.emit('error');
  }

  close() {
    if (this.readyState === CLOSED) {
      return;
    }

    this.readyState = CLOSED;
    this.#onClose();
  }
}

const parseJson = <T>(schema: z.core.$ZodType<T>, raw: unknown): T | undefined => {
  if (typeof raw !== 'string') {
    return undefined;
  }

  try {
    return z.safeParse(schema, JSON.parse(raw)).data;
  } catch {
    return undefined;
  }
};

const chunk = <T>(items: readonly T[], size: number): T[][] => {
  const parts: T[][] = [];

  for (let index = 0; index < items.length; index += size) {
    parts.push(items.slice(index, index + size));
  }

  return parts;
};

type ParentSource = Pick<EventSource, 'addEventListener' | 'close'>;

export type StreamFetch = (url: string, init?: RequestInit) => Promise<Response>;

export type StreamMultiplexerOptions = {
  createSource?: (url: string, init?: EventSourceInit) => ParentSource;
  fetch?: StreamFetch;
  staleMs?: number;
};

type ParentState = {
  source: ParentSource;
  sessionId?: string;
  heardAt: number;
  abort: AbortController;
  channels: Map<string, MultiplexedChannel>;
  pendingOpen: Map<string, MultiplexedChannel>;
  pendingClose: Set<string>;
  flushScheduled: boolean;
  idleScheduled: boolean;
  controlQueue: Promise<void>;
  stopWatch: () => void;
};

type MultiplexControl = {
  fetcher: StreamFetch;
  isActive: (state: ParentState) => boolean;
  closeParent: (state: ParentState, notifyError: boolean) => void;
  scheduleIdleClose: (state: ParentState) => void;
  scheduleFlush: (state: ParentState) => void;
};

const postJson = (
  fetcher: StreamFetch,
  url: string,
  body: unknown,
  signal: AbortSignal,
): Promise<Response> =>
  fetcher(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

const watchParent = (stale: () => boolean, onStale: () => void, staleMs: number) => {
  const check = () => {
    if ((typeof document === 'undefined' || document.visibilityState === 'visible') && stale()) {
      onStale();
    }
  };

  const timer = setInterval(check, Math.max(1000, Math.floor(staleMs / 3)));

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', check);
  }

  return () => {
    clearInterval(timer);

    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', check);
    }
  };
};

const failBatch = (
  control: MultiplexControl,
  state: ParentState,
  entries: readonly (readonly [string, MultiplexedChannel])[],
) => {
  for (const [id, channel] of entries) {
    if (state.channels.get(id) === channel) {
      state.channels.delete(id);
      channel.fail();
    }
  }

  control.scheduleIdleClose(state);
};

const sendCloses = async (
  control: MultiplexControl,
  state: ParentState,
  sessionId: string,
  toClose: readonly string[],
) => {
  for (const ids of chunk(toClose, MAX_MULTIPLEX_CHANNELS)) {
    if (!control.isActive(state)) {
      return false;
    }

    const response = await postJson(
      control.fetcher,
      multiplexClosePath(sessionId),
      { ids },
      state.abort.signal,
    );

    if (!control.isActive(state)) {
      return false;
    }

    if (response.status === 410 || response.status === 401) {
      control.closeParent(state, true);

      return false;
    }
  }

  return true;
};

const sendOpens = async (
  control: MultiplexControl,
  state: ParentState,
  sessionId: string,
  toOpen: readonly (readonly [string, MultiplexedChannel])[],
) => {
  for (const entries of chunk(toOpen, MAX_MULTIPLEX_CHANNELS)) {
    if (!control.isActive(state)) {
      return;
    }

    const response = await postJson(
      control.fetcher,
      multiplexOpenPath(sessionId),
      { channels: entries.map(([id, channel]) => ({ id, path: channel.url })) },
      state.abort.signal,
    );

    if (!control.isActive(state)) {
      return;
    }

    if (response.status === 400) {
      failBatch(control, state, entries);
    } else if (!response.ok) {
      control.closeParent(state, true);

      return;
    }
  }
};

const sendControlBatch = async (
  control: MultiplexControl,
  state: ParentState,
  sessionId: string,
  toClose: readonly string[],
  toOpen: readonly (readonly [string, MultiplexedChannel])[],
) => {
  try {
    if (await sendCloses(control, state, sessionId, toClose)) {
      await sendOpens(control, state, sessionId, toOpen);
    }
  } catch {
    control.closeParent(state, true);
  }
};

const attachParentListeners = (control: MultiplexControl, state: ParentState) => {
  const onActive =
    (handle: (event: MessageEvent<unknown>) => void) => (event: MessageEvent<unknown>) => {
      if (!control.isActive(state)) {
        return;
      }

      state.heardAt = Date.now();
      handle(event);
    };

  state.source.addEventListener(
    MULTIPLEX_EVENTS.session,
    onActive((event) => {
      const id = parseJson(SessionIdSchema, event.data);

      if (!id) {
        control.closeParent(state, true);

        return;
      }

      state.sessionId = id;
      control.scheduleFlush(state);
    }),
  );

  state.source.addEventListener(
    MULTIPLEX_EVENTS.ping,
    onActive(() => {}),
  );

  state.source.addEventListener(
    MULTIPLEX_EVENTS.channelOpen,
    onActive((event) => {
      const payload = parseJson(ChannelOpenEventSchema, event.data);

      if (payload) {
        state.channels.get(payload.id)?.markOpen();
      }
    }),
  );

  state.source.addEventListener(
    MULTIPLEX_EVENTS.channelEvent,
    onActive((event) => {
      const payload = parseJson(ChannelMessageEventSchema, event.data);
      const channel = payload ? state.channels.get(payload.id) : undefined;

      if (!payload || !channel || channel.readyState === CLOSED) {
        return;
      }

      channel.markOpen();
      channel.emit(payload.event, payload.data);
    }),
  );

  state.source.addEventListener(
    MULTIPLEX_EVENTS.channelEnd,
    onActive((event) => {
      const payload = parseJson(ChannelEndEventSchema, event.data);
      const channel = payload ? state.channels.get(payload.id) : undefined;

      if (!payload || !channel) {
        return;
      }

      state.channels.delete(payload.id);
      state.pendingOpen.delete(payload.id);
      state.pendingClose.delete(payload.id);
      channel.fail();
      control.scheduleIdleClose(state);
    }),
  );

  state.source.addEventListener('error', () => control.closeParent(state, true));
};

const queueFlush = (control: MultiplexControl, state: ParentState) => {
  if (state.flushScheduled || !state.sessionId || !control.isActive(state)) {
    return;
  }

  state.flushScheduled = true;
  queueMicrotask(() => {
    state.flushScheduled = false;

    const sessionId = state.sessionId;

    if (!control.isActive(state) || !sessionId) {
      return;
    }

    const toClose = [...state.pendingClose];
    const toOpen = [...state.pendingOpen.entries()];

    state.pendingClose.clear();
    state.pendingOpen.clear();

    if (!toClose.length && !toOpen.length) {
      return;
    }

    state.controlQueue = state.controlQueue.then(() =>
      sendControlBatch(control, state, sessionId, toClose, toOpen),
    );
  });
};

const queueIdleClose = (control: MultiplexControl, state: ParentState) => {
  if (state.idleScheduled || state.channels.size > 0 || !control.isActive(state)) {
    return;
  }

  state.idleScheduled = true;
  queueMicrotask(() => {
    state.idleScheduled = false;

    if (control.isActive(state) && state.channels.size === 0) {
      control.closeParent(state, false);
    }
  });
};

const registerChannel = (
  control: MultiplexControl,
  state: ParentState,
  id: string,
  path: string,
) => {
  const channel = new MultiplexedChannel(path, () => {
    if (state.channels.get(id) !== channel) {
      return;
    }

    state.channels.delete(id);

    if (state.pendingOpen.delete(id)) {
      control.scheduleIdleClose(state);

      return;
    }

    if (control.isActive(state) && state.sessionId) {
      state.pendingClose.add(id);

      if (state.channels.size > 0) {
        control.scheduleFlush(state);
      } else {
        control.scheduleIdleClose(state);
      }
    }
  });

  state.channels.set(id, channel);
  state.pendingOpen.set(id, channel);
  control.scheduleFlush(state);

  return channel;
};

const startParent = (
  createSource: (url: string, init?: EventSourceInit) => ParentSource,
  control: MultiplexControl,
  staleMs: number,
): ParentState => {
  const state: ParentState = {
    source: createSource(MULTIPLEX_STREAM_PATH, { withCredentials: true }),
    heardAt: Date.now(),
    abort: new AbortController(),
    channels: new Map(),
    pendingOpen: new Map(),
    pendingClose: new Set(),
    flushScheduled: false,
    idleScheduled: false,
    controlQueue: Promise.resolve(),
    stopWatch: () => {},
  };

  attachParentListeners(control, state);
  state.stopWatch = watchParent(
    () => Date.now() - state.heardAt > staleMs,
    () => control.closeParent(state, true),
    staleMs,
  );

  return state;
};

export const createStreamMultiplexer = (options: StreamMultiplexerOptions = {}) => {
  const createSource =
    options.createSource ?? ((url: string, init?: EventSourceInit) => new EventSource(url, init));

  const fetcher: StreamFetch = options.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const staleMs = options.staleMs ?? SSE_STALE_MS;

  let active: ParentState | undefined;
  let nextChannelId = 0;

  const closeParent = (state: ParentState, notifyError: boolean) => {
    if (active !== state) {
      return;
    }

    active = undefined;
    state.stopWatch();
    state.abort.abort();
    state.source.close();

    const remaining = [...state.channels.values()];

    state.channels.clear();
    state.pendingOpen.clear();
    state.pendingClose.clear();

    if (notifyError) {
      for (const channel of remaining) {
        channel.fail();
      }
    }
  };

  const control: MultiplexControl = {
    fetcher,
    isActive: (state) => active === state,
    closeParent,
    scheduleIdleClose: (state) => queueIdleClose(control, state),
    scheduleFlush: (state) => queueFlush(control, state),
  };

  return {
    open: (path: string): StreamSource => {
      if (!active) {
        active = startParent(createSource, control, staleMs);
      }

      return registerChannel(control, active, String((nextChannelId += 1)), path);
    },
    reset: () => {
      if (active) {
        closeParent(active, false);
      }
    },
  };
};

type EventSourceOpener = (path: string, init?: EventSourceInit) => StreamSource;

let shared: ReturnType<typeof createStreamMultiplexer> | undefined;
let customOpener: EventSourceOpener | undefined;

export const setEventSourceOpener = (opener?: EventSourceOpener) => {
  customOpener = opener;
  shared?.reset();
};

export const openEventSource = (path: string, init?: EventSourceInit): StreamSource => {
  if (customOpener) {
    return customOpener(path, init);
  }

  if (!isMultiplexedStreamPath(path)) {
    return new EventSource(path, init);
  }

  shared ??= createStreamMultiplexer();

  return shared.open(path);
};
