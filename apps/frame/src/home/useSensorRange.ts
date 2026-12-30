import { fetchSensorRange } from '../data/details-api';
import { useFrame } from '../data/store';
import { useRead } from '../data/useRead';
import type { SensorRange } from './sensor';

export const useSensorRange = (id: string, range: SensorRange) => {
  const day = useFrame('history')?.[id];

  const { status, data, retry } = useRead(
    range === '24h'
      ? undefined
      : { key: `${id}\n${range}`, load: (signal) => fetchSensorRange(id, range, signal) },
  );

  if (range === '24h') return { status: 'ready' as const, series: day, retry };

  return { status, series: status === 'ready' ? data : undefined, retry };
};
