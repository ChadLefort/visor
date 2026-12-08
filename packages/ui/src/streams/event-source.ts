import { IMAGE_REFS_HEADERS } from '@visor/shared/images/attachments';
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
  StreamOpenResponseSchema,
} from '@visor/shared/streams/multiplex';
import { backoffDelay, SSE_STALE_MS } from '@visor/shared/streams/transport';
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
  retryAttempt = 0;
  openedAt?: number;
  retryTimer?: ReturnType<typeof setTimeout>;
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

  cancelRetry() {
    if (this.retryTimer === undefined) {
      return false;
    }

    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;

    return true;
  }

  markOpen(force = false) {
    if (this.readyState === CLOSED || (!force && this.readyState !== CONNECTING)) {
      return;
    }

    this.readyState = OPEN;
    this.openedAt = Date.now();
    this.emit('open');
  }

  markConnecting() {
    if (this.readyState === CLOSED) {
      return;
    }

    this.openedAt = undefined;
    this.readyState = CONNECTING;
    this.emit('error');
  }

  fail() {
    if (this.readyState === CLOSED) {
      return;
    }

    this.cancelRetry();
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

const isAuthStatus = (status: number) => status === 401 || status === 403;

const isRetryableStatus = (status: number) => status === 429 || status >= 500;

const isVisible = () => typeof document === 'undefined' || document.visibilityState === 'visible';

const watchWake = (onWake: () => void) => {
  const check = () => {
    if (isVisible()) {
      onWake();
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('online', check);
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', check);
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', check);
    }

    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', check);
    }
  };
};

type ParentSource = Pick<EventSource, 'addEventListener' | 'close'> & {
  readonly readyState?: number;
};

type StreamFetch = (url: string, init?: RequestInit) => Promise<Response>;

export type StreamMultiplexerOptions = {
  createSource?: (url: string, init?: EventSourceInit) => ParentSource;
  fetch?: StreamFetch;
  staleMs?: number;
};

type ChannelEntry = readonly [string, MultiplexedChannel];

type ParentState = {
  source: ParentSource;
  sessionId?: string;
  heardAt: number;
  abort: AbortController;
  pendingOpen: Map<string, MultiplexedChannel>;
  retryOpen: Map<string, MultiplexedChannel>;
  pendingClose: Set<string>;
  flushScheduled: boolean;
  openRetryTimer?: ReturnType<typeof setTimeout>;
  openRetryAttempt: number;
  controlQueue: Promise<void>;
  stopWatch: () => void;
};

type MultiplexRuntime = {
  createSource: (url: string, init?: EventSourceInit) => ParentSource;
  fetcher: StreamFetch;
  staleMs: number;
  channels: Map<string, MultiplexedChannel>;
  active?: ParentState;
  reconnectTimer?: ReturnType<typeof setTimeout>;
  stopReconnectWake: () => void;
  reconnectAttempt: number;
  idleScheduled: boolean;
  nextChannelId: number;
};

const discardBody = (response: Response) => {
  // oxlint-disable-next-line visor/comments
  // Chrome keeps a request whose answer is never read alive for as long as the page lives.
  void response.body?.cancel().catch(() => {});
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
    // oxlint-disable-next-line visor/comments -- the server hub hands each channel the open request's headers
    // Channels reach their routes with the open request's headers, so every one gets image refs.
    headers: { 'Content-Type': 'application/json', ...IMAGE_REFS_HEADERS },
    body: JSON.stringify(body),
    signal,
  });

const watchParent = (stale: () => boolean, onStale: () => void, staleMs: number) => {
  const check = () => {
    if (isVisible() && stale()) {
      onStale();
    }
  };

  const timer = setInterval(check, Math.max(1000, Math.floor(staleMs / 3)));
  const stopWake = watchWake(check);

  return () => {
    clearInterval(timer);
    stopWake();
  };
};

const clearOpenRetry = (state: ParentState) => {
  clearTimeout(state.openRetryTimer);
  state.openRetryTimer = undefined;
};

const dropRetryOpen = (state: ParentState, id: string) => {
  const removed = state.retryOpen.delete(id);

  if (removed && state.retryOpen.size === 0) {
    clearOpenRetry(state);
  }

  return removed;
};

const stopReconnectWait = (runtime: MultiplexRuntime) => {
  clearTimeout(runtime.reconnectTimer);
  runtime.reconnectTimer = undefined;
  runtime.stopReconnectWake();
  runtime.stopReconnectWake = () => {};
};

const teardownParent = (runtime: MultiplexRuntime, state: ParentState) => {
  if (runtime.active !== state) {
    return false;
  }

  runtime.active = undefined;
  state.stopWatch();
  clearOpenRetry(state);
  state.abort.abort();
  state.source.close();
  state.pendingOpen.clear();
  state.retryOpen.clear();
  state.pendingClose.clear();

  return true;
};

const stopWhenIdle = (runtime: MultiplexRuntime) => {
  if (runtime.channels.size > 0) {
    return;
  }

  if (runtime.active) {
    teardownParent(runtime, runtime.active);
  }

  stopReconnectWait(runtime);
  runtime.reconnectAttempt = 0;
};

const scheduleIdleClose = (runtime: MultiplexRuntime) => {
  if (
    runtime.idleScheduled ||
    runtime.channels.size > 0 ||
    (!runtime.active && !runtime.reconnectTimer)
  ) {
    return;
  }

  runtime.idleScheduled = true;
  queueMicrotask(() => {
    runtime.idleScheduled = false;
    stopWhenIdle(runtime);
  });
};

const connectParent = (runtime: MultiplexRuntime) => {
  stopReconnectWait(runtime);

  if (!runtime.active && runtime.channels.size > 0) {
    runtime.active = startParent(runtime);
  }
};

const scheduleReconnect = (runtime: MultiplexRuntime) => {
  if (runtime.reconnectTimer || runtime.active) {
    return;
  }

  const delay = backoffDelay(runtime.reconnectAttempt);

  runtime.reconnectAttempt += 1;
  runtime.reconnectTimer = setTimeout(() => connectParent(runtime), delay);
  runtime.stopReconnectWake = watchWake(() => connectParent(runtime));
};

const reconnectParent = (runtime: MultiplexRuntime, state: ParentState) => {
  if (!teardownParent(runtime, state)) {
    return;
  }

  const live = [...runtime.channels.values()];

  if (live.length > 0) {
    scheduleReconnect(runtime);

    for (const channel of live) {
      channel.cancelRetry();
      channel.markConnecting();
    }
  }

  stopWhenIdle(runtime);
};

const failParent = (runtime: MultiplexRuntime, state: ParentState) => {
  if (!teardownParent(runtime, state)) {
    return;
  }

  stopReconnectWait(runtime);
  runtime.reconnectAttempt = 0;

  const remaining = [...runtime.channels.values()];

  runtime.channels.clear();

  for (const channel of remaining) {
    channel.fail();
  }
};

const failBatch = (runtime: MultiplexRuntime, entries: readonly ChannelEntry[]) => {
  for (const [id, channel] of entries) {
    if (runtime.channels.get(id) === channel) {
      runtime.channels.delete(id);
      channel.fail();
    }
  }

  scheduleIdleClose(runtime);
};

const scheduleChannelReopen = (
  runtime: MultiplexRuntime,
  id: string,
  channel: MultiplexedChannel,
) => {
  if (channel.retryTimer !== undefined) {
    return;
  }

  const delay = backoffDelay(channel.retryAttempt);

  channel.retryAttempt += 1;
  channel.retryTimer = setTimeout(() => {
    channel.retryTimer = undefined;

    if (runtime.channels.get(id) !== channel || !runtime.active) {
      return;
    }

    runtime.active.pendingOpen.set(id, channel);
    queueFlush(runtime, runtime.active);
  }, delay);
};

const requeueOpens = (
  runtime: MultiplexRuntime,
  state: ParentState,
  entries: readonly ChannelEntry[],
) => {
  const live: MultiplexedChannel[] = [];

  for (const [id, channel] of entries) {
    if (runtime.channels.get(id) === channel && channel.readyState === CONNECTING) {
      state.retryOpen.set(id, channel);
      live.push(channel);
    }
  }

  if (live.length === 0) {
    scheduleIdleClose(runtime);

    return;
  }

  if (!state.openRetryTimer) {
    const delay = backoffDelay(state.openRetryAttempt);

    state.openRetryAttempt += 1;
    state.openRetryTimer = setTimeout(() => {
      state.openRetryTimer = undefined;

      if (runtime.active !== state) {
        return;
      }

      for (const [id, channel] of state.retryOpen) {
        if (runtime.channels.get(id) === channel) {
          state.pendingOpen.set(id, channel);
        }
      }

      state.retryOpen.clear();
      queueFlush(runtime, state);
    }, delay);
  }

  for (const channel of live) {
    channel.markConnecting();
  }

  if (state.retryOpen.size === 0) {
    clearOpenRetry(state);
  }
};

const sendCloses = async (
  runtime: MultiplexRuntime,
  state: ParentState,
  sessionId: string,
  toClose: readonly string[],
) => {
  for (const ids of chunk(toClose, MAX_MULTIPLEX_CHANNELS)) {
    if (runtime.active !== state) {
      return false;
    }

    let response: Response;

    try {
      response = await postJson(
        runtime.fetcher,
        multiplexClosePath(sessionId),
        { ids },
        state.abort.signal,
      );
    } catch {
      return runtime.active === state;
    }

    discardBody(response);

    if (runtime.active !== state) {
      return false;
    }

    if (response.status === 410) {
      reconnectParent(runtime, state);

      return false;
    }

    if (isAuthStatus(response.status)) {
      failParent(runtime, state);

      return false;
    }
  }

  return true;
};

const rejectedIdsOf = async (response: Response) => {
  try {
    const parsed = z.safeParse(StreamOpenResponseSchema, await response.json()).data;

    return parsed?.rejected?.length ? new Set(parsed.rejected.map((item) => item.id)) : undefined;
  } catch {
    return undefined;
  }
};

const sendOpens = async (
  runtime: MultiplexRuntime,
  state: ParentState,
  sessionId: string,
  toOpen: readonly ChannelEntry[],
) => {
  const chunks = chunk(toOpen, MAX_MULTIPLEX_CHANNELS);

  for (let index = 0; index < chunks.length; index += 1) {
    if (runtime.active !== state) {
      return;
    }

    const entries = chunks[index];

    if (!entries) {
      continue;
    }

    let response: Response;

    try {
      response = await postJson(
        runtime.fetcher,
        multiplexOpenPath(sessionId),
        { channels: entries.map(([id, channel]) => ({ id, path: channel.url })) },
        state.abort.signal,
      );
    } catch {
      if (runtime.active === state) {
        requeueOpens(runtime, state, chunks.slice(index).flat());
      }

      return;
    }

    if (runtime.active !== state || !response.ok) {
      discardBody(response);
    }

    if (runtime.active !== state) {
      return;
    }

    if (response.status === 410) {
      reconnectParent(runtime, state);

      return;
    }

    if (isAuthStatus(response.status)) {
      failParent(runtime, state);

      return;
    }

    if (isRetryableStatus(response.status)) {
      requeueOpens(runtime, state, chunks.slice(index).flat());

      return;
    }

    if (!response.ok) {
      failBatch(runtime, entries);
      continue;
    }

    state.openRetryAttempt = 0;

    const rejected = await rejectedIdsOf(response);

    if (runtime.active !== state) {
      return;
    }

    if (rejected) {
      failBatch(
        runtime,
        entries.filter(([id]) => rejected.has(id)),
      );
    }
  }
};

const queueFlush = (runtime: MultiplexRuntime, state: ParentState) => {
  if (state.flushScheduled || !state.sessionId || runtime.active !== state) {
    return;
  }

  state.flushScheduled = true;
  queueMicrotask(() => {
    state.flushScheduled = false;

    const sessionId = state.sessionId;

    if (runtime.active !== state || !sessionId) {
      return;
    }

    const toClose = [...state.pendingClose];
    const toOpen = [...state.pendingOpen.entries()];

    state.pendingClose.clear();
    state.pendingOpen.clear();

    if (!toClose.length && !toOpen.length) {
      return;
    }

    state.controlQueue = state.controlQueue.then(async () => {
      try {
        if (await sendCloses(runtime, state, sessionId, toClose)) {
          await sendOpens(runtime, state, sessionId, toOpen);
        }
      } catch {
        reconnectParent(runtime, state);
      }
    });
  });
};

const handleSession = (runtime: MultiplexRuntime, state: ParentState, raw: unknown) => {
  const id = parseJson(SessionIdSchema, raw);

  if (!id) {
    failParent(runtime, state);

    return;
  }

  state.sessionId = id;
  clearOpenRetry(state);
  state.openRetryAttempt = 0;
  state.pendingOpen.clear();
  state.retryOpen.clear();
  state.pendingClose.clear();

  for (const [channelId, channel] of runtime.channels) {
    channel.cancelRetry();
    state.pendingOpen.set(channelId, channel);
  }

  queueFlush(runtime, state);
};

const handleChannelEnd = (runtime: MultiplexRuntime, state: ParentState, raw: unknown) => {
  const payload = parseJson(ChannelEndEventSchema, raw);
  const channel = payload ? runtime.channels.get(payload.id) : undefined;

  if (!payload || !channel) {
    return;
  }

  state.pendingOpen.delete(payload.id);
  dropRetryOpen(state, payload.id);
  state.pendingClose.delete(payload.id);

  if (payload.reason === 'refused') {
    runtime.channels.delete(payload.id);
    channel.fail();
    scheduleIdleClose(runtime);

    return;
  }

  scheduleChannelReopen(runtime, payload.id, channel);
  channel.markConnecting();
};

const handleChannelEvent = (runtime: MultiplexRuntime, state: ParentState, raw: unknown) => {
  runtime.reconnectAttempt = 0;

  const payload = parseJson(ChannelMessageEventSchema, raw);
  const channel = payload ? runtime.channels.get(payload.id) : undefined;

  if (!payload || !channel || channel.readyState === CLOSED) {
    return;
  }

  dropRetryOpen(state, payload.id);
  state.pendingOpen.delete(payload.id);
  channel.markOpen();

  if (
    payload.event !== MULTIPLEX_EVENTS.ping &&
    payload.event !== 'error' &&
    channel.openedAt !== undefined &&
    Date.now() - channel.openedAt >= SSE_STALE_MS
  ) {
    channel.retryAttempt = 0;
  }

  channel.emit(payload.event, payload.data);
};

const attachParentListeners = (runtime: MultiplexRuntime, state: ParentState) => {
  const onActive =
    (handle: (event: MessageEvent<unknown>) => void) => (event: MessageEvent<unknown>) => {
      if (runtime.active !== state) {
        return;
      }

      state.heardAt = Date.now();
      handle(event);
    };

  state.source.addEventListener(
    MULTIPLEX_EVENTS.session,
    onActive((event) => handleSession(runtime, state, event.data)),
  );

  state.source.addEventListener(
    MULTIPLEX_EVENTS.ping,
    onActive(() => {
      runtime.reconnectAttempt = 0;
    }),
  );

  state.source.addEventListener(
    MULTIPLEX_EVENTS.channelOpen,
    onActive((event) => {
      runtime.reconnectAttempt = 0;

      const payload = parseJson(ChannelOpenEventSchema, event.data);

      if (!payload) {
        return;
      }

      dropRetryOpen(state, payload.id);
      state.pendingOpen.delete(payload.id);
      runtime.channels.get(payload.id)?.markOpen(true);
    }),
  );

  state.source.addEventListener(
    MULTIPLEX_EVENTS.channelEvent,
    onActive((event) => handleChannelEvent(runtime, state, event.data)),
  );

  state.source.addEventListener(
    MULTIPLEX_EVENTS.channelEnd,
    onActive((event) => handleChannelEnd(runtime, state, event.data)),
  );

  state.source.addEventListener('error', () => {
    if (state.source.readyState === CLOSED) {
      failParent(runtime, state);
    } else {
      reconnectParent(runtime, state);
    }
  });
};

const startParent = (runtime: MultiplexRuntime): ParentState => {
  const state: ParentState = {
    source: runtime.createSource(MULTIPLEX_STREAM_PATH, { withCredentials: true }),
    heardAt: Date.now(),
    abort: new AbortController(),
    pendingOpen: new Map(),
    retryOpen: new Map(),
    pendingClose: new Set(),
    flushScheduled: false,
    openRetryAttempt: 0,
    controlQueue: Promise.resolve(),
    stopWatch: () => {},
  };

  attachParentListeners(runtime, state);
  state.stopWatch = watchParent(
    () => Date.now() - state.heardAt > runtime.staleMs,
    () => reconnectParent(runtime, state),
    runtime.staleMs,
  );

  return state;
};

const closeChannel = (runtime: MultiplexRuntime, id: string, channel: MultiplexedChannel) => {
  if (runtime.channels.get(id) !== channel) {
    return;
  }

  const waitingToReopen = channel.cancelRetry();

  runtime.channels.delete(id);

  const active = runtime.active;
  const removedRetry = active ? dropRetryOpen(active, id) : false;

  if (
    !active ||
    waitingToReopen ||
    removedRetry ||
    active.pendingOpen.delete(id) ||
    !active.sessionId
  ) {
    scheduleIdleClose(runtime);

    return;
  }

  active.pendingClose.add(id);

  if (runtime.channels.size > 0) {
    queueFlush(runtime, active);
  } else {
    scheduleIdleClose(runtime);
  }
};

export const createStreamMultiplexer = (options: StreamMultiplexerOptions = {}) => {
  const runtime: MultiplexRuntime = {
    createSource:
      options.createSource ?? ((url: string, init?: EventSourceInit) => new EventSource(url, init)),
    fetcher: options.fetch ?? ((url, init) => globalThis.fetch(url, init)),
    staleMs: options.staleMs ?? SSE_STALE_MS,
    channels: new Map(),
    stopReconnectWake: () => {},
    reconnectAttempt: 0,
    idleScheduled: false,
    nextChannelId: 0,
  };

  return {
    open: (path: string): StreamSource => {
      const id = String((runtime.nextChannelId += 1));
      const channel = new MultiplexedChannel(path, () => closeChannel(runtime, id, channel));

      runtime.channels.set(id, channel);

      if (runtime.active) {
        runtime.active.pendingOpen.set(id, channel);
        queueFlush(runtime, runtime.active);
      } else if (!runtime.reconnectTimer) {
        runtime.active = startParent(runtime);
      }

      return channel;
    },
    reset: () => {
      if (runtime.active) {
        teardownParent(runtime, runtime.active);
      }

      stopReconnectWait(runtime);
      runtime.reconnectAttempt = 0;

      // oxlint-disable-next-line visor/comments -- stream owners reopen from their error listener
      // A listener can reopen as it fails, so the map is cleared first to keep that new channel.
      const live = Array.from(runtime.channels.values());

      runtime.channels.clear();

      for (const channel of live) {
        channel.fail();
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
