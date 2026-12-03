import type { FrameSensorHistory } from '@visor/shared/frame/frame-devices';
import { useEffect, useState } from 'react';

import { fetchSensorRange } from '../data/details-api';
import { useFrame } from '../data/store';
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
  const [read, setRead] = useState<{ key: string; read: RangeRead }>();
  const [attempt, setAttempt] = useState(0);
  const key = `${id}\n${range}\n${attempt}`;

  useEffect(() => {
    if (range === '24h') return;

    const abort = new AbortController();

    fetchSensorRange(id, range, abort.signal).then(
      (series) => setRead({ key, read: { status: 'ready', series } }),
      () => {
        if (!abort.signal.aborted) setRead({ key, read: { status: 'failed' } });
      },
    );

    return () => abort.abort();
  }, [id, range, key]);

  const shown: RangeRead =
    range === '24h'
      ? { status: 'ready', series: day }
      : read?.key === key
        ? read.read
        : { status: 'loading' };

  return { read: shown, retry: () => setAttempt((count) => count + 1) };
};
