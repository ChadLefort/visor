import type {
  FrameCallResult,
  FrameEventNames,
  FrameHomeCall,
  FrameStreamSchemas,
} from '@visor/shared/frame';
import { useSyncExternalStore } from 'react';
import type * as z from 'zod/mini';

import type { HeardRing } from '../camera/ring';
import { keptState } from './kept';

export type SectionName = (typeof FrameEventNames)[number];

/** Each stream section's data, by its event name, as the contract defines them. */
export type Sections = { [N in SectionName]: z.infer<(typeof FrameStreamSchemas)[N]> };

/**
 * Where the stream stands. `since` is when the last section arrived, so a frame that lost Visor can
 * say how old what it shows is.
 */
export type Connection =
  | { state: 'connecting' | 'live'; since?: number }
  | { state: 'offline'; since?: number }
  | { state: 'unpaired' };

export type PendingConfirm = Extract<FrameCallResult, { status: 'confirm' }> & {
  call: FrameHomeCall;
  /** The entity's name, for saying what failed. */
  name: string;
};

export type FrameState = Partial<Sections> & {
  connection: Connection;
  /** A setup code from the page's fragment: on its way, or refused. */
  pairing?: 'pending' | 'failed';
  /** One line saying what just failed, shown until it times out. */
  notice?: { text: string; at: number };
  /** A sensitive Home Assistant call waiting on the owner's yes. */
  confirm?: PendingConfirm;
  /** The last doorbell ring this frame heard (camera/RingGate.tsx). */
  ring?: HeardRing;
  /** Beszel's servers as Visor sent them, unchecked until a server card reads them (servers/). */
  servers?: string;
  /** Until when Stay awake keeps this frame off the photos and the night clock. */
  awake?: number;
  /** The night clock, shown now from the quick controls until the screen is touched. */
  nightNow?: boolean;
  /** Whether the idle photos stay on the one showing, as this frame's quick controls set it. */
  paused?: boolean;
  /** The brightness a finger is dragging in the quick controls, shown before it's posted. */
  preview?: number;
  /** The brightness as Visor last streamed it, for going back to when it refuses a change. */
  streamedBrightness?: Sections['brightness'];
};

type Key = keyof FrameState;

/**
 * The frame's state, one value per key, each with listeners of its own: a section that changes
 * re-renders only what reads that section, and a photo swap or a clock tick touches none of it.
 */
export const createStore = (initial: FrameState) => {
  const values: FrameState = { ...initial };
  const listeners = new Map<Key, Set<() => void>>();

  return {
    get: <K extends Key>(key: K): FrameState[K] => values[key],
    set: <K extends Key>(key: K, value: FrameState[K]) => {
      if (Object.is(values[key], value)) return;

      values[key] = value;

      for (const listener of listeners.get(key) ?? []) listener();
    },
    subscribe: (key: Key, listener: () => void) => {
      const set = listeners.get(key) ?? new Set();

      set.add(listener);
      listeners.set(key, set);

      return () => {
        set.delete(listener);
      };
    },
  };
};

export type FrameStore = ReturnType<typeof createStore>;

export const store = createStore({ connection: { state: 'connecting' }, ...keptState() });

/** One key of the frame's state, re-rendering only when that key changes. */
export const useFrame = <K extends Key>(key: K): FrameState[K] =>
  useSyncExternalStore(
    (listener) => store.subscribe(key, listener),
    () => store.get(key),
  );

export const NOTICE_MS = 6000;

export const showNotice = (text: string, target: FrameStore = store) =>
  target.set('notice', { text, at: Date.now() });
