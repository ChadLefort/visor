import { persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import * as z from 'zod/mini';

const SETTLED_MS = 2000;

const starting = persistedStore<{ pages: string[] }>({
  key: 'visor:artifacts:starting',
  defaults: { pages: [] },
  schema: z.object({ pages: z.array(z.string()) }),
});

const others = (src: string) => starting.getState().pages.filter((page) => page !== src);

const started = (src: string) => starting.setState({ pages: others(src) });

// oxlint-disable-next-line visor/comments -- Safari and WebKitGTK run a sandboxed frame on the app's own thread
// There a page in an endless loop freezes the app too, each time its chat opens. Only a page that
// froze it is still marked when the app loads again.
const frozen = new Set(starting.getState().pages);

export const frozeLastTime = (src: string) => frozen.has(src);

export const forgetFreeze = (src: string) => {
  frozen.delete(src);
};

export const useMarkStart = (src: string, loaded: boolean) => {
  useEffect(() => {
    const clear = () => started(src);

    starting.setState({ pages: [...others(src), src] });
    addEventListener('pagehide', clear);

    return () => {
      removeEventListener('pagehide', clear);
      clear();
    };
  }, [src]);

  useEffect(() => {
    if (!loaded) return;

    const settled = setTimeout(() => started(src), SETTLED_MS);

    return () => clearTimeout(settled);
  }, [src, loaded]);
};
