import { getLogger } from '@logtape/logtape';
import { FRAME_SERVERS_EVENT, FrameEventNames, FrameStreamSchemas } from '@visor/shared/frame';
import { FrameServersSchema } from '@visor/shared/frame-servers';
import * as z from 'zod/mini';

const logger = getLogger(['visor', 'frame', 'hub']);

/** Every section the hub sends: the frame's own, and Beszel's, which frames parse only when they show it. */
const SECTIONS = [...FrameEventNames, FRAME_SERVERS_EVENT] as const;

const SCHEMAS = { ...FrameStreamSchemas, [FRAME_SERVERS_EVENT]: FrameServersSchema } as const;

export type FrameSection = (typeof SECTIONS)[number];

/** How a section is read, and what tells the hub it may have changed. */
export type SectionSource = {
  read: (signal: AbortSignal) => unknown;
  /** Calls `changed` whenever the section may differ; returns what stops watching. */
  watch: (changed: () => void) => () => void;
};

export type FrameSources = Record<FrameSection, SectionSource>;

type Send = (section: FrameSection, data: string) => void;

type HubOptions = {
  /** How long a burst of changes waits before one read. */
  debounceMs?: number;
  /** The longest a steady stream of changes holds a read back. */
  maxWaitMs?: number;
  now?: () => number;
};

type SectionState = {
  json?: string;
  hash?: bigint | number;
  timer?: ReturnType<typeof setTimeout>;
  firstAt?: number;
  reading: boolean;
  again: boolean;
};

// Sends a section to every frame when its JSON differs from the last one sent.
const publish = (
  subscribers: ReadonlySet<Send>,
  section: FrameSection,
  value: unknown,
  state: SectionState,
) => {
  const parsed = z.safeParse(SCHEMAS[section], value);

  if (!parsed.success) {
    logger.warning('The frame section {section} did not match its schema.', { section });

    return;
  }

  const json = JSON.stringify(parsed.data);
  const hash = Bun.hash(json);

  if (hash === state.hash && json === state.json) return;

  state.json = json;
  state.hash = hash;

  for (const send of subscribers) send(section, json);
};

type Timing = Required<HubOptions>;

// Runs `read` once a burst of changes settles, or after the longest wait while they keep coming,
// and once more after a read that was going on when another change came.
const debounce = (
  state: SectionState,
  { debounceMs, maxWaitMs, now }: Timing,
  read: () => void,
) => {
  if (state.reading) {
    state.again = true;

    return;
  }

  const time = now();

  state.firstAt ??= time;

  if (state.timer && time - state.firstAt >= maxWaitMs) return;

  clearTimeout(state.timer);
  state.timer = setTimeout(() => {
    state.timer = undefined;
    state.firstAt = undefined;
    read();
  }, debounceMs);
};

/**
 * One reading of each section shared by every open frame. A section is read again when its source
 * says it may have changed, once a burst settles, and sent only when its JSON differs from what
 * was last sent, so an unrelated change never resends photos or the home. A new frame gets every
 * section at once. Sources run only while a frame is connected.
 */
export const createFrameHub = (
  sources: FrameSources,
  { debounceMs = 250, maxWaitMs = 2000, now = Date.now }: HubOptions = {},
) => {
  const timing = { debounceMs, maxWaitMs, now };
  const subscribers = new Set<Send>();
  let sections = new Map<FrameSection, SectionState>();
  let stops: (() => void)[] = [];
  let abort = new AbortController();

  const read = async (section: FrameSection, state: SectionState) => {
    const { signal } = abort;

    state.reading = true;
    state.again = false;

    try {
      const value = await sources[section].read(signal);

      if (!signal.aborted) publish(subscribers, section, value, state);
    } catch (error) {
      // The last good reading stays; the frame marks it stale itself if nothing comes.
      if (!signal.aborted)
        logger.warning('The frame section {section} could not be read: {error}', {
          section,
          error: error instanceof Error ? error.name : 'unknown',
        });
    } finally {
      state.reading = false;

      if (state.again && !signal.aborted) schedule(section);
    }
  };

  function schedule(section: FrameSection) {
    const state = sections.get(section);

    if (state) debounce(state, timing, () => void read(section, state));
  }

  const start = () => {
    abort = new AbortController();
    sections = new Map(SECTIONS.map((section) => [section, { reading: false, again: false }]));
    stops = SECTIONS.map((section) => sources[section].watch(() => schedule(section)));

    for (const [section, state] of sections) void read(section, state);
  };

  const stop = () => {
    abort.abort();

    for (const stopWatching of stops) stopWatching();

    for (const state of sections.values()) clearTimeout(state.timer);

    stops = [];
    sections = new Map();
  };

  return {
    /** Sends every section read so far, then each change, until the returned function is called. */
    subscribe: (send: Send) => {
      subscribers.add(send);

      if (subscribers.size === 1) start();
      else for (const [section, state] of sections) if (state.json) send(section, state.json);

      return () => {
        if (!subscribers.delete(send)) return;

        if (subscribers.size === 0) stop();
      };
    },
    /** Reads a section again now, as after an action the frame took. */
    refresh: (section: FrameSection) => schedule(section),
    close: () => {
      subscribers.clear();
      stop();
    },
  };
};

export type FrameHub = ReturnType<typeof createFrameHub>;
