import type { FrameEntity, FrameHomeCall } from '@visor/frame-shared/wire/frame';

import { runHomeCall } from '../data/actions';
import { useHeld } from './useHeld';

export const switchCall = (
  entity: string,
  on: boolean,
  data?: FrameHomeCall['data'],
): FrameHomeCall => ({ entity, service: on ? 'turn_on' : 'turn_off', ...(data ? { data } : {}) });

export const useHomeCall = (entity: FrameEntity) => {
  const held = useHeld(entity.state);
  const on = held.value === 'on';

  const send = async (call: FrameHomeCall, optimistic?: string) => {
    const settle =
      optimistic !== undefined && !entity.sensitive ? held.hold(optimistic) : undefined;

    const ok = await runHomeCall(call, entity.name);

    return settle ? settle(ok) : ok;
  };

  return {
    state: held.value,
    send,
    toggle: () => void send(switchCall(entity.id, !on), on ? 'off' : 'on'),
  };
};
