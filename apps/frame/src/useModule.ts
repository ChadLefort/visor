import { useEffect, useState } from 'react';

import { pageIsUp } from './data/api';

/** How long after the first paint the split code loads, unless it's wanted sooner. */
const PRELOAD_MS = 2000;

const RECOVER_MS = 30_000;

let recovering = false;

/**
 * A split chunk failed to load, as on a dropped link or after Visor updated the page. Chrome keeps a
 * failed module in its module map, so importing it again fails at once; the page reloads instead,
 * once Visor serves it, trying every 30 seconds until then.
 */
const recover = () => {
  if (recovering) return;

  recovering = true;

  const attempt = () =>
    void pageIsUp().then((up) => (up ? location.reload() : setTimeout(attempt, RECOVER_MS)));

  setTimeout(attempt, RECOVER_MS);
};

/**
 * A split module, loaded a moment after the page shows, or at once when `wanted`. It's held in
 * state rather than behind `React.lazy` and `Suspense`, which would hold back a tap's first frame
 * even once the code is there.
 */
export const useModule = <T>(load: () => Promise<T>, wanted: boolean) => {
  const [loaded, setLoaded] = useState<T>();

  useEffect(() => {
    if (loaded) return undefined;

    let live = true;

    const fetch = () =>
      void load().then((module) => {
        if (live) setLoaded(module);
      }, recover);

    if (wanted) {
      fetch();

      return () => {
        live = false;
      };
    }

    const timer = setTimeout(fetch, PRELOAD_MS);

    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [load, loaded, wanted]);

  return loaded;
};
