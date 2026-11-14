import type { FrameEntity, FrameHomeCall } from '@visor/shared/frame';
import { useEffect, useRef } from 'react';

import { useHeld } from './useHeld';

/** How long the steps wait for another tap before the target goes to Home Assistant. */
const PAUSE_MS = 600;

/**
 * A thermostat's target as the owner steps it: each tap moves the shown target on from the last,
 * one call goes once the taps pause, and the target goes back to Home Assistant's if it fails or
 * Home Assistant reports another. Three quick taps up from 70 send 73, once.
 */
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
      PAUSE_MS,
    );
  };

  return { target: target.value, nudge };
};
