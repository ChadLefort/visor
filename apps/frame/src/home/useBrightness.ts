import { bulbColor } from '@visor/frame-shared/devices/lights';
import type { FrameEntity } from '@visor/frame-shared/wire/frame';
import { useState } from 'react';

import { useHeld } from './useHeld';
import { useHomeCall } from './useHomeCall';
import { useThrottled } from './useThrottled';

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
