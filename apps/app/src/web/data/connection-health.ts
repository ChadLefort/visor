import { useEffect, useState } from 'react';
import { createStore, useStore } from 'zustand';

export type ConnectionHealth = 'live' | 'reconnecting' | 'offline';

/** Most drops mend within a moment, like a phone waking or changing networks, so they say nothing. */
const QUIET_MS = 4000;

const OFFLINE_MS = 30_000;

type Clock = { downSince?: number; visibleSince: number };

export const connectionHealth = (
  { downSince, visibleSince }: Clock,
  now: number,
): ConnectionHealth => {
  if (downSince === undefined) return 'live';

  // Time put away doesn't count: the app was off screen, not waiting.
  const down = now - Math.max(downSince, visibleSince);

  if (down < QUIET_MS) return 'live';

  return down >= OFFLINE_MS ? 'offline' : 'reconnecting';
};

const dropped = new Set<string>();
const clock = createStore<Clock>()(() => ({ visibleSince: 0 }));

export const reportStream = (id: string, down: boolean) => {
  const before = dropped.size;

  if (down) dropped.add(id);
  else dropped.delete(id);

  if (before === 0 && dropped.size > 0) clock.setState({ downSince: Date.now() });
  else if (before > 0 && dropped.size === 0) clock.setState({ downSince: undefined });
};

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') clock.setState({ visibleSince: Date.now() });
  });
}

export const useConnectionHealth = (): ConnectionHealth => {
  const downSince = useStore(clock, (state) => state.downSince);
  const visibleSince = useStore(clock, (state) => state.visibleSince);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (downSince === undefined) return;

    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(timer);
  }, [downSince]);

  return connectionHealth({ downSince, visibleSince }, now);
};
