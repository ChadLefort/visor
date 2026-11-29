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

export type Sections = { [N in SectionName]: z.infer<(typeof FrameStreamSchemas)[N]> };

export type Connection =
  | { state: 'connecting' | 'live'; since?: number }
  | { state: 'offline'; since?: number }
  | { state: 'unpaired' };

export type PendingConfirm = Extract<FrameCallResult, { status: 'confirm' }> & {
  call: FrameHomeCall;
  name: string;
};

export type FrameState = Partial<Sections> & {
  connection: Connection;
  pairing?: 'pending' | 'failed';
  notice?: { text: string; at: number };
  confirm?: PendingConfirm;
  ring?: HeardRing;
  /** Beszel's servers as Visor sent them, unchecked until a server card reads them (servers/). */
  servers?: string;
  awake?: number;
  nightNow?: boolean;
  paused?: boolean;
  preview?: number;
  streamedBrightness?: Sections['brightness'];
};

type Key = keyof FrameState;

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

export const useFrame = <K extends Key>(key: K): FrameState[K] =>
  useSyncExternalStore(
    (listener) => store.subscribe(key, listener),
    () => store.get(key),
  );

export const NOTICE_MS = 6000;

export const showNotice = (text: string, target: FrameStore = store) =>
  target.set('notice', { text, at: Date.now() });
