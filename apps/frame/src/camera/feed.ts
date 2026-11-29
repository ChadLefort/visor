import { useEffect, useState } from 'react';

import { openCamera } from './connect';
import { INITIAL_CAMERA } from './signalling';
import type { CameraState } from './signalling';

export type CameraFeed = { state: CameraState; stream?: MediaStream };

type Watcher = (feed: CameraFeed) => void;

type Held = {
  feed: CameraFeed;
  watchers: Set<Watcher>;
  close: () => void;
  linger?: ReturnType<typeof setTimeout>;
};

const LINGER_MS = 10_000;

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
    retry: (entity: string) => {
      const entry = held.get(entity);

      if (!entry) return;

      entry.close();
      update(entry, { state: INITIAL_CAMERA, stream: undefined });
      connect(entity, entry);
    },
    open: () => held.size,
  };
};

const feeds = createFeeds();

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
