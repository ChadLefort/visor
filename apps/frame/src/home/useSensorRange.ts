import type { FrameSensorHistory } from '@visor/shared/frame/frame-devices';

import { fetchSensorRange } from '../data/details-api';
import { useFrame } from '../data/store';
import { useRead } from '../data/useRead';
import type { SensorRange } from './sensor';

export type RangeRead =
  | { status: 'ready'; series: FrameSensorHistory | undefined }
  | { status: 'loading' }
  | { status: 'failed' };

/**
 * A sensor's readings over `range`: its last day from the stream, else 7 or 30 days fetched for it,
 * fetched again by `retry`. The view keeps the last day's whatever the fetch does.
 */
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
