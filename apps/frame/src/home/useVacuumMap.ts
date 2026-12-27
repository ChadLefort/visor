import type { FrameVacuumMap } from '@visor/frame-shared/devices/vacuum';
import type { FrameEntity } from '@visor/frame-shared/wire/frame';
import { useEffect, useState } from 'react';

import { fetchVacuumMap } from '../data/details-api';

export const useVacuumMap = (entity: FrameEntity) => {
  const [map, setMap] = useState<FrameVacuumMap>();

  useEffect(() => {
    if (!entity.mapVersion) return;

    const abort = new AbortController();

    void fetchVacuumMap(entity.id, abort.signal).then(setMap, () => undefined);

    return () => abort.abort();
  }, [entity.id, entity.mapVersion]);

  return entity.mapVersion ? map : undefined;
};
