import { useEffect, useState } from 'react';

import { newestDownloads } from './release';
import type { Downloads } from './release';

export const useNewestDownloads = (deployed: Downloads) => {
  const [downloads, setDownloads] = useState(deployed);

  useEffect(() => {
    let shown = true;

    void newestDownloads(deployed).then((newest) => {
      if (shown) setDownloads(newest);
    });

    return () => {
      shown = false;
    };
  }, [deployed]);

  return downloads;
};
