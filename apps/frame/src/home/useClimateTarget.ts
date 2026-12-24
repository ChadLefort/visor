import { FRAME_GATES } from '@visor/frame-shared/wire/frame';
import type { FrameEntity, FrameHomeCall } from '@visor/frame-shared/wire/frame';
import { useEffect, useRef } from 'react';

import { useHeld } from './useHeld';

export const useClimateTarget = (
  entity: FrameEntity,
  send: (call: FrameHomeCall) => Promise<boolean>,
) => {
  const target = useHeld(entity.target);
  const step = entity.unit === '°C' ? 0.5 : 1;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const nudge = (direction: 1 | -1) => {
    if (target.value === undefined) return;

    const temperature = target.value + direction * step;

    const settle = target.hold(temperature);

    clearTimeout(timer.current);
    timer.current = setTimeout(
      () =>
        void send({ entity: entity.id, service: 'set_temperature', data: { temperature } }).then(
          settle,
        ),
      FRAME_GATES.climatePauseMs,
    );
  };

  return { target: target.value, nudge };
};
