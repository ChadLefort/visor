import type { FrameSensorHistory } from '@visor/frame-shared/wire/devices';

import { fetchSensorRange } from '../data/details-api';
import { useFrame } from '../data/store';
import { useRead } from '../data/useRead';
import type { SensorRange } from './sensor';

export type RangeRead =
  | { status: 'ready'; series: FrameSensorHistory | undefined }
  | { status: 'loading' }
  | { status: 'failed' };

export const useSensorRange = (id: string, range: SensorRange) => {
  const day = useFrame('history')?.[id];

  const { status, data, retry } = useRead(
    range === '24h'
      ? undefined
      : { key: `${id}\n${range}`, load: (signal) => fetchSensorRange(id, range, signal) },
  );

  const read: RangeRead =
    range === '24h'
      ? { status: 'ready', series: day }
      : status === 'ready'
        ? { status, series: data }
        : { status };

  return { read, retry };
};
