import { useEffect, useState } from 'react';

import { openCamera } from './connect';
import { createFeeds } from './feed';
import type { CameraFeed } from './feed';

const feeds = createFeeds(openCamera);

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
