import type { FrameEntity } from '@visor/frame-shared/wire/frame';

import { fetchVacuumMap } from '../data/details-api';
import { useRead } from '../data/useRead';

export const useVacuumMap = ({ id, mapVersion }: FrameEntity) =>
  useRead(
    mapVersion ? { key: id, load: (signal) => fetchVacuumMap(id, signal) } : undefined,
    mapVersion,
  ).data;
