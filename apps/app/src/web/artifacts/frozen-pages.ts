import { persistedStore } from '@visor/ui/state/persisted';
import { useEffect, useState } from 'react';
import * as z from 'zod/mini';

const SETTLED_MS = 2000;
const BEAT_MS = 1000;
const STUCK_MS = 3 * BEAT_MS;

const starting = persistedStore<{ seen: Record<string, number> }>({
  key: 'visor:artifacts:starting',
  defaults: { seen: {} },
  schema: z.object({ seen: z.record(z.string(), z.number()) }),
});

const beat = (src: string) =>
  starting.setState(({ seen }) => ({ seen: { ...seen, [src]: Date.now() } }));

const started = (src: string) =>
  starting.setState(({ seen: { [src]: _started, ...others } }) => ({ seen: others }));

// oxlint-disable-next-line visor/comments -- Safari and WebKitGTK run a sandboxed frame on the app's own thread
// There a page in an endless loop freezes the app too, each time its chat opens. A page that is
// starting in another tab is marked as well, but that tab still renews its mark.
const frozen = new Set(
  Object.entries(starting.getState().seen).flatMap(([src, at]) =>
    Date.now() - at > STUCK_MS ? [src] : [],
  ),
);

export const frozeLastTime = (src: string) => frozen.has(src);

export const forgetFreeze = (src: string) => {
  frozen.delete(src);
};

export const useMarkStart = (src: string, loaded: boolean) => {
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    if (!loaded) return;

    const settling = setTimeout(() => setSettled(true), SETTLED_MS);

    return () => clearTimeout(settling);
  }, [loaded]);

  useEffect(() => {
    if (settled) return;

    const clear = () => started(src);

    beat(src);

    const beating = setInterval(() => beat(src), BEAT_MS);

    addEventListener('pagehide', clear);

    return () => {
      clearInterval(beating);
      removeEventListener('pagehide', clear);
      clear();
    };
  }, [src, settled]);
};
