import { useSyncExternalStore } from 'react';

type PartialListener = (text: string) => void;

const latest = new Map<string, string>();
const listeners = new Map<string, Set<PartialListener>>();

export const partialChannelKey = (queryKey: readonly unknown[]) => JSON.stringify(queryKey);

export const hasLivePartialListener = (key: string) => (listeners.get(key)?.size ?? 0) > 0;

export const publishLivePartial = (key: string, text: string) => {
  latest.set(key, text);

  const subscribed = listeners.get(key);

  if (!subscribed) return;

  for (const listener of subscribed) listener(text);
};

export const clearLivePartial = (key: string) => {
  latest.delete(key);
};

const subscribeLivePartial = (key: string, listener: PartialListener) => {
  let subscribed = listeners.get(key);

  if (!subscribed) {
    subscribed = new Set();
    listeners.set(key, subscribed);
  }

  subscribed.add(listener);

  return () => {
    subscribed.delete(listener);

    if (subscribed.size === 0) listeners.delete(key);
  };
};

const noSubscription = () => () => {};

export const useLivePartial = (key: string | undefined) =>
  useSyncExternalStore(
    key ? (changed: () => void) => subscribeLivePartial(key, changed) : noSubscription,
    () => (key ? latest.get(key) : undefined),
  );
