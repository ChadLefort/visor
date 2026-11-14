import { useEffect, useState } from 'react';

// The live views' code (WebRTC, the shared connections, their styles), split from everything else
// and loaded only when a camera is about to show: never ahead of time, unlike `useModule`, since
// most of the frame's days have no camera on screen.

const loadViews = () => import('./views');

type Views = Awaited<ReturnType<typeof loadViews>>;

/** The live views once loaded, loading them when `wanted`. A failed load tries again next time. */
export const useCameraViews = (wanted: boolean) => {
  const [views, setViews] = useState<Views>();

  useEffect(() => {
    if (!wanted || views) return undefined;

    let live = true;

    loadViews().then(
      (loaded) => {
        if (live) setViews(loaded);
      },
      () => {
        // A dropped link: the next ring or card asks again.
      },
    );

    return () => {
      live = false;
    };
  }, [wanted, views]);

  return views;
};
