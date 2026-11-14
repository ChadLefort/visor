import type { HomeAssistantLive, LiveChange } from '../live';

type Followed = Pick<HomeAssistantLive, 'retain' | 'onChange'>;

/**
 * Follows Home Assistant while started: its connection held open, `changed` told of every change,
 * and whatever `also` starts, like a timer, kept running until it stops.
 */
export const followHome = (
  live: Followed,
  changed: (change: LiveChange) => void,
  also?: () => () => void,
) => {
  let stop: (() => void) | undefined;

  return {
    start: () => {
      if (stop) return;

      const release = live.retain();
      const detach = live.onChange(changed);
      const end = also?.();

      stop = () => {
        end?.();
        detach();
        release();
        stop = undefined;
      };
    },
    stop: () => stop?.(),
  };
};

type WatchOptions = {
  live: Followed;
  changed: (change: LiveChange) => void;
  /** What listeners are sent, which `announce` compares with what they last heard. */
  read?: () => unknown;
  also?: () => () => void;
};

/**
 * Listeners that keep Home Assistant followed while any subscribe. `announce` tells them only
 * when what `read` gives has changed since they last heard; `notify` tells them regardless.
 */
export const createWatch = ({ live, changed, read, also }: WatchOptions) => {
  const listeners = new Set<() => void>();
  const following = followHome(live, changed, also);
  let last = '';

  const notify = () => {
    for (const listener of listeners) listener();
  };

  /** Notes what `read` gives now, saying whether that changed. */
  const moved = () => {
    const next = JSON.stringify(read?.());

    if (next === last) return false;

    last = next;

    return true;
  };

  return {
    notify,
    moved,
    announce: () => {
      if (moved()) notify();
    },
    watched: () => listeners.size > 0,
    subscribe: (listener: () => void) => {
      if (!listeners.size) {
        last = JSON.stringify(read?.());
        following.start();
      }

      listeners.add(listener);

      return () => {
        listeners.delete(listener);

        if (!listeners.size) following.stop();
      };
    },
    close: () => {
      listeners.clear();
      following.stop();
    },
  };
};
