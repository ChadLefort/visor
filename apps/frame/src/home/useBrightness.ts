import type { FrameEntity } from '@visor/shared/frame';
import { bulbColor } from '@visor/shared/frame-lights';
import { useState } from 'react';

import { useHeld } from './useHeld';
import { useHomeCall } from './useHomeCall';
import { useThrottled } from './useThrottled';

/**
 * A light's brightness as the owner sets it: dragged, a preset, or on and off. The level shows at
 * once and holds until Home Assistant reports it, and goes back if the call fails; a drag sends at
 * most every 250 ms and once on release. On comes back at the light's last brightness.
 */
export const useBrightness = (entity: FrameEntity) => {
  const { state, send, toggle } = useHomeCall(entity);
  const on = state === 'on';
  const [dragging, setDragging] = useState<number>();
  const held = useHeld(entity.brightness, 'match');
  const level = dragging ?? (on ? Math.round(held.value ?? 100) : 0);

  const brightness = (value: number) => {
    if (value === 0) {
      void send({ entity: entity.id, service: 'turn_off' }, 'off');

      return;
    }

    const settle = held.hold(value);

    void send({ entity: entity.id, service: 'turn_on', data: { brightness: value } }, 'on').then(
      settle,
    );
  };

  const slider = useThrottled(brightness);

  return {
    on,
    level,
    color: bulbColor(entity),
    send,
    brightness,
    power: toggle,
    onMove: (value: number) => {
      setDragging(value);
      slider.push(value);
    },
    onRelease: () => {
      slider.flush();
      setDragging(undefined);
    },
  };
};
