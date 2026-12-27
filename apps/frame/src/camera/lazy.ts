import { useEffect, useState } from 'react';

import { recover } from '../useModule';

const loadViews = () => import('./views');

type Views = Awaited<ReturnType<typeof loadViews>>;

export const useCameraViews = (wanted: boolean) => {
  const [views, setViews] = useState<Views>();

  useEffect(() => {
    if (!wanted || views) return undefined;

    let live = true;

    loadViews()
      .then((loaded) => {
        if (live) setViews(loaded);
      })
      .catch(recover);

    return () => {
      live = false;
    };
  }, [wanted, views]);

  return views;
};
