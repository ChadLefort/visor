import { useEffect, useState } from 'react';

import { openCamera } from './connect';
import { type CameraState, INITIAL_CAMERA } from './signalling';

/** What a view of a camera shows: where its connection stands, and its stream once it has one. */
export type CameraFeed = { state: CameraState; stream?: MediaStream };

type Watcher = (feed: CameraFeed) => void;

type Held = {
  feed: CameraFeed;
  watchers: Set<Watcher>;
  close: () => void;
  linger?: ReturnType<typeof setTimeout>;
};

/** How long a camera stays connected after its last view goes, so a swipe back finds it live. */
export const LINGER_MS = 10_000;

/**
 * Opens and shares one connection per camera between its views, and closes it `lingerMs` after
 * the last one lets go. `open` is `openCamera`, or a fake in tests.
 */
export const createFeeds = (open = openCamera, lingerMs = LINGER_MS) => {
  const held = new Map<string, Held>();

  const update = (entry: Held, change: Partial<CameraFeed>) => {
    entry.feed = { ...entry.feed, ...change };

    for (const watcher of entry.watchers) watcher(entry.feed);
  };

  const connect = (entity: string, entry: Held) => {
    entry.close = open(entity, {
      onState: (state) => update(entry, { state }),
      onStream: (stream) => update(entry, { stream }),
    });
  };

  return {
    /** Watches `entity`'s feed, connecting if no one else is; returns what lets it go. */
    watch: (entity: string, watcher: Watcher) => {
      let entry = held.get(entity);

      if (!entry) {
        entry = { feed: { state: INITIAL_CAMERA }, watchers: new Set(), close: () => {} };
        held.set(entity, entry);
        connect(entity, entry);
      }

      const own = entry;

      clearTimeout(own.linger);
      own.linger = undefined;
      own.watchers.add(watcher);
      watcher(own.feed);

      return () => {
        if (!own.watchers.delete(watcher) || own.watchers.size) return;

        own.linger = setTimeout(() => {
          held.delete(entity);
          own.close();
        }, lingerMs);
      };
    },
    /** Starts `entity`'s connection over, as after an error, for everyone watching it. */
    retry: (entity: string) => {
      const entry = held.get(entity);

      if (!entry) return;

      entry.close();
      update(entry, { state: INITIAL_CAMERA, stream: undefined });
      connect(entity, entry);
    },
    /** How many cameras are connected, lingering ones included. */
    open: () => held.size,
  };
};

const feeds = createFeeds();

/**
 * `entity`'s feed while `active`, shared with any other view of it. Letting go keeps it connected
 * for `LINGER_MS` more.
 */
export const useCameraFeed = (entity: string | undefined, active: boolean) => {
  const [feed, setFeed] = useState<CameraFeed>();

  useEffect(() => {
    if (!entity || !active) return undefined;

    const release = feeds.watch(entity, setFeed);

    return () => release();
  }, [entity, active]);

  return {
    feed: active ? feed : undefined,
    retry: () => {
      if (entity) feeds.retry(entity);
    },
  };
};
